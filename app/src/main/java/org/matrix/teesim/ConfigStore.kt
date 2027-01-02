package org.matrix.teesim

import android.os.FileObserver
import java.io.File
import org.json.JSONObject

/**
 * Reads, validates and watches [Const.configFile]. The schema is DESIGN.md "config.json
 * (daemon-owned)". A mistake in one profile costs that profile alone: it is reported as a [Problem]
 * and the others load. [ConfigException] is for a file that yields no profile at all; the caller
 * then keeps the last-good config.
 */
object ConfigStore {

    class ConfigException(
        message: String,
        val code: String,
        val problems: List<Problem> = emptyList(),
    ) : Exception(message)

    /** What a [Problem] costs its profile. */
    enum class Effect {
        /** The profile runs without the part at fault. */
        PART,
        /** The profile runs as it last worked, until the daemon restarts. */
        OLD,
        /** The profile does not run. */
        OFF,
    }

    /**
     * Something wrong with one profile. [code] and its [detail] are what the WebUI words for the
     * user; [other] is the profile a claim was lost to.
     */
    data class Problem(
        val profile: String,
        val code: String,
        val detail: String,
        val other: String,
        val effect: Effect,
    )

    private class Fault(val code: String, val detail: String = "", val other: String = "") :
        Exception("$code $detail $other".trim())

    // The accepted apps[] entry shapes: a package name (the app as installed for the primary user),
    // the same name suffixed with @N for Android user N (a work profile or a secondary user), or
    // the advanced raw-uid token uid:N.
    private val PKG_RE = Regex("^[A-Za-z0-9_.]+(@\\d+)?$")
    private val UID_RE = Regex("^uid:\\d+$")
    /** A verified boot hash as a profile may write it: SHA-256 as 64 hex characters, lowercased. */
    private val HEX64_RE = Regex("^[0-9a-f]{64}$")

    /** One profile as written by the WebUI, before resolution against the device. */
    data class ProfileConfig(
        val id: String,
        val keybox: String, // relative to Const.DATA_DIR
        // The file's content when the profile was loaded, so a profile kept past its keybox's
        // deletion still has it.
        val keyboxBytes: ByteArray,
        val mode: String, // "patch" | "generation"
        val patchSystem: String,
        val patchVendor: String,
        val patchBoot: String,
        val osVersion: String, // system_property | "16" | "16.0.0" | "160000"
        val brand: String,
        val device: String,
        val product: String,
        val manufacturer: String,
        val model: String,
        val serial: String,
        val imei: String,
        val meid: String,
        val imei2: String,
        // The verified boot hash this profile attests, as 64 hex characters, or empty to take the
        // default ([ProfileDefaults]). It is the hash the profile's root of trust attests, and
        // nothing more: the TA's key-encryption key is built without it, so changing it leaves
        // every key readable.
        val verifiedBootHash: String,
        val apps: List<String>,
        // When true, the profile ALSO targets every installed user app (uid >= first app uid) that
        // no OTHER profile claims — including apps installed later, since the daemon re-resolves on
        // each package change. At most one profile may set this (checked below); it lets the apps
        // list be empty, the auto set covering it.
        val autoIncludeNewApps: Boolean,
        // When true, every value this profile attests that differs from the harvest is written
        // into the system property it is read from, and ro.boot.vbmeta.digest follows this
        // profile's verified boot hash (see App.applySystemProps). There is one set of properties
        // on the device, so at most one profile may ask (checked below). Absent means false.
        val applyProperties: Boolean,
    )

    data class Config(
        val version: Int,
        val profiles: List<ProfileConfig>,
        val problems: List<Problem> = emptyList(),
    )

    /**
     * Parse and validate the on-disk config. A profile that cannot be used is taken from [previous]
     * as it last worked, or left out when it is not there. Throws [ConfigException] when that
     * leaves no profile to run.
     */
    fun load(previous: Config? = null): Config {
        val f = Const.configFile
        if (!f.exists())
            throw ConfigException("config.json not found at ${f.absolutePath}", "config-missing")

        val root =
            try {
                JSONObject(f.readText())
            } catch (e: Exception) {
                throw ConfigException(
                    "config.json is not valid JSON: ${e.message}",
                    "config-damaged",
                )
            }

        val version = root.optInt("version", 0)
        if (version != 1)
            throw ConfigException(
                "unsupported config version $version (expected 1)",
                "config-damaged",
            )
        val entries = root.optJSONObject("profiles")
        if (entries == null || entries.length() == 0)
            throw ConfigException("config.json has no profiles", "config-empty")

        val claims = Claims()
        val problems = ArrayList<Problem>()
        val faults = LinkedHashMap<String, Fault>()
        val profiles = ArrayList<ProfileConfig>()
        for (id in entries.keys()) {
            try {
                val lost = ArrayList<Fault>()
                profiles.add(claims.admit(parse(id, entries.optJSONObject(id)), lost))
                lost.mapTo(problems) { Problem(id, it.code, it.detail, it.other, Effect.PART) }
            } catch (e: Fault) {
                faults[id] = e
            }
        }
        // Last, so a profile that is no longer valid never takes an app from one that is.
        for ((id, fault) in faults) {
            val kept =
                try {
                    previous
                        ?.profiles
                        ?.firstOrNull { it.id == id }
                        ?.let { claims.admit(it, ArrayList()) }
                } catch (_: Fault) {
                    null
                }
            kept?.let { profiles.add(it) }
            val effect = if (kept != null) Effect.OLD else Effect.OFF
            problems.add(Problem(id, fault.code, fault.detail, fault.other, effect))
        }
        if (profiles.isEmpty())
            throw ConfigException("no profile in config.json can be used", "", problems)
        return Config(version, profiles, problems)
    }

    /** Read one profile on its own terms; what it shares with the others is [Claims]' business. */
    private fun parse(id: String, p: JSONObject?): ProfileConfig {
        if (p == null) throw Fault("entry")

        val keybox = p.optString("keybox", "").trim()
        if (keybox.isEmpty()) throw Fault("keybox-none")
        val keyboxFile = File(Const.DATA_DIR, keybox)
        if (!keyboxFile.isFile) throw Fault("keybox-missing", keybox)
        val keyboxBytes =
            try {
                keyboxFile.readBytes()
            } catch (_: java.io.IOException) {
                throw Fault("keybox-damaged", keybox)
            }
        // Empty, or the zeros storage hands back for a write it lost.
        if (keyboxBytes.all { it.toInt() == 0 }) throw Fault("keybox-damaged", keybox)

        // Operation mode: patch (re-sign the real hardware attestation) or generation (mint the
        // whole key). Defaults to patch; a level whose hardware is unavailable still falls back
        // to generation at resolve time.
        val mode = p.optString("mode", "patch").trim().lowercase()
        if (mode != "patch" && mode != "generation") throw Fault("value", "mode")

        // A spoofed verified boot hash is 32 bytes of hex, the shape of the real one: a
        // malformed value would otherwise reach the TA's root of trust as a short or empty
        // OCTET STRING and every chain it signs would be refused for a reason nothing names.
        // The all-zero hash is what a device with no verified boot reports, and attestation is
        // refused for it, so it is the one well-formed value this field cannot usefully hold.
        // Refusing it here also keeps ro.boot.vbmeta.digest honest: that property is never written
        // all-zero, so a profile attesting zeros would leave it saying something else entirely.
        val bootHash = p.optString("verifiedBootHash", "").trim().lowercase()
        if (bootHash.isNotEmpty() && (!HEX64_RE.matches(bootHash) || bootHash.all { it == '0' }))
            throw Fault("value", "verifiedBootHash")

        val patch = p.optJSONObject("patchLevel") ?: JSONObject()
        val apps =
            p.optJSONArray("apps")?.let { arr ->
                (0 until arr.length()).map { arr.optString(it).trim() }
            } ?: emptyList()

        return ProfileConfig(
            id = id,
            keybox = keybox,
            keyboxBytes = keyboxBytes,
            mode = mode,
            // Defaults for an omitted field mirror the shipped config: an empty system
            // patch (reuse the harvested value) and the conventional YYYY-MM-05
            // vendor/boot patch; an absent osVersion is likewise left empty.
            patchSystem = patch.optString("system", ""),
            patchVendor = patch.optString("vendor", "YYYY-MM-05"),
            patchBoot = patch.optString("boot", "YYYY-MM-05"),
            osVersion =
                p.opt("osVersion")?.toString()?.trim().takeUnless { it.isNullOrEmpty() } ?: "",
            brand = p.optString("brand", ""),
            device = p.optString("device", ""),
            product = p.optString("product", ""),
            manufacturer = p.optString("manufacturer", ""),
            model = p.optString("model", ""),
            serial = p.optString("serial", ""),
            imei = p.optString("imei", ""),
            meid = p.optString("meid", ""),
            imei2 = p.optString("imei2", ""),
            verifiedBootHash = bootHash,
            apps = apps,
            autoIncludeNewApps = p.optBoolean("autoIncludeNewApps", false),
            // Opt-in: an absent key means no, so a config written before the flag existed keeps
            // the one write the daemon made then (ro.boot.vbmeta.*, from the harvest) and nothing
            // more until someone asks for it.
            applyProperties = p.optBoolean("applyProperties", false),
        )
    }

    /**
     * What only one profile may hold: an app, the device's system properties, and the apps nobody
     * named. The first profile to ask gets it, and a later one runs without it.
     */
    private class Claims {
        private val entries = HashMap<String, String>() // apps[] entry -> owning profile id
        private val uids = HashMap<Int, String>() // effective caller uid -> owning profile id
        private var properties: String? = null
        private var newApps: String? = null

        /**
         * [p] with only what it may hold, adding what it could not to [lost]. Throws, and claims
         * nothing, when no app is left to it.
         */
        fun admit(p: ProfileConfig, lost: MutableList<Fault>): ProfileConfig {
            val auto = p.autoIncludeNewApps && (newApps ?: p.id) == p.id
            if (p.autoIncludeNewApps && !auto) lost.add(Fault("new-apps-taken", other = newApps!!))

            val apps = p.apps.filter { entry ->
                val fault = refusal(entry, p.id)
                if (fault != null) lost.add(fault)
                fault == null
            }
            if (apps.isEmpty() && !auto) throw lost.firstOrNull() ?: Fault("apps-none")
            for (entry in apps) {
                entries[entry] = p.id
                uidOf(entry).takeIf { it >= 0 }?.let { uids[it] = p.id }
            }
            if (auto) newApps = p.id

            val props = p.applyProperties && (properties ?: p.id) == p.id
            if (props) properties = p.id
            else if (p.applyProperties) lost.add(Fault("properties-taken", other = properties!!))
            return p.copy(apps = apps, autoIncludeNewApps = auto, applyProperties = props)
        }

        /**
         * Why [entry] cannot go to profile [id], or null when it can. The uid is compared as well
         * as the text because two entries that read differently may name one caller: a package and
         * its uid:N token, or two packages sharing a uid. Scope.parse splits pkg@user, so the uid
         * is the per-user one: the same package in two users is two callers and may legitimately
         * sit in two profiles.
         */
        private fun refusal(entry: String, id: String): Fault? {
            if (!PKG_RE.matches(entry) && !(UID_RE.matches(entry) && uidOf(entry) >= 0))
                return Fault("app-invalid", entry)
            val owner = entries[entry] ?: uids[uidOf(entry)] ?: return null
            return if (owner == id) null else Fault("app-taken", entry, owner)
        }

        private fun uidOf(entry: String): Int = Scope.parse(entry).uid
    }

    private var observer: FileObserver? = null

    /**
     * Watch the data dir for config.json / keybox / overrides.json changes and invoke [onChange].
     * Uses the directory-level FileObserver (editors write via a temp file + rename).
     */
    fun watch(onChange: () -> Unit) {
        File(Const.DATA_DIR).mkdirs()
        val mask =
            FileObserver.CLOSE_WRITE or
                FileObserver.MOVED_TO or
                FileObserver.MOVED_FROM or
                FileObserver.DELETE
        observer =
            object : FileObserver(File(Const.DATA_DIR), mask) {
                override fun onEvent(event: Int, path: String?) {
                    path ?: return
                    if (
                        path == "config.json" || path == "overrides.json" || path.endsWith(".xml")
                    ) {
                        SystemLogger.info("ConfigStore: change detected in $path")
                        onChange()
                    }
                }
            }
        observer?.startWatching()
        SystemLogger.info(
            "ConfigStore: watching ${Const.DATA_DIR} for config/keybox/overrides changes"
        )
    }
}
