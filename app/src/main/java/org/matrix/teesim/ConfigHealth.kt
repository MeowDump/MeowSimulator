package org.matrix.teesim

import org.json.JSONArray
import org.json.JSONObject

/** What of config.json is in force and what is wrong with the rest, for the WebUI's dashboard. */
object ConfigHealth {

    private class State(
        val error: String,
        val problems: List<ConfigStore.Problem>,
        val active: List<ConfigStore.ProfileConfig>,
    )

    @Volatile private var state: State? = null

    /** [config] is what the daemon runs, [failure] why the file on disk could not replace it. */
    fun update(config: ConfigStore.Config?, failure: ConfigStore.ConfigException?) {
        val next =
            State(
                error = failure?.code ?: "",
                problems = failure?.problems ?: config?.problems ?: emptyList(),
                active = config?.profiles ?: emptyList(),
            )
        if (next.problems != state?.problems) {
            for (p in next.problems) {
                val of = if (p.other.isEmpty()) "" else " (profile '${p.other}')"
                SystemLogger.warning(
                    "ConfigHealth: profile '${p.profile}' ${p.effect}: ${p.code} ${p.detail}$of"
                )
            }
        }
        state = next
    }

    /** Null until the config has been read once. */
    fun toJson(): JSONObject? {
        val now = state ?: return null
        val refused = refusedProfiles()
        val problems = JSONArray()
        for (p in now.problems) {
            if (p.profile in refused && p.effect != ConfigStore.Effect.PART) continue
            problems.put(toJson(p))
        }
        for (p in now.active) {
            if (p.id in refused) problems.put(toJson(damagedKeybox(p)))
        }
        val active = JSONArray()
        for (p in now.active) active.put(JSONObject().put("profile", p.id).put("keybox", p.keybox))
        return JSONObject()
            .put("error", now.error)
            .put("problems", problems)
            .put("active", active)
    }

    /** The profiles the interceptor could not build from the push it last answered. */
    private fun refusedProfiles(): Set<String> {
        val refused = Control.refused ?: return emptySet()
        val pushed = Scope.lastResolved()?.takeIf { it.epoch == refused.epoch } ?: return emptySet()
        return refused.indexes.mapNotNullTo(HashSet()) { pushed.scopes.getOrNull(it)?.profileId }
    }

    private fun damagedKeybox(p: ConfigStore.ProfileConfig) =
        ConfigStore.Problem(p.id, "keybox-damaged", p.keybox, "", ConfigStore.Effect.OFF)

    private fun toJson(p: ConfigStore.Problem): JSONObject =
        JSONObject()
            .put("profile", p.profile)
            .put("code", p.code)
            .put("detail", p.detail)
            .put("other", p.other)
            .put("effect", p.effect.name.lowercase())
}
