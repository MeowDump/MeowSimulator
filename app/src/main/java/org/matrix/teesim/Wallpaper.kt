package org.matrix.teesim

import android.app.WallpaperManager
import android.content.Context
import java.util.Locale
import org.json.JSONObject

/**
 * The wallpaper's main color, for the WebUI's wallpaper colors: it answers on phones that leave
 * Android's own palette at its stock values, and on releases that have no such palette.
 */
object Wallpaper {
    @Volatile private var context: Context? = null

    fun init(context: Context) {
        this.context = context
    }

    fun color(): JSONObject {
        val manager = context?.getSystemService(WallpaperManager::class.java)
        val colors =
            manager?.getWallpaperColors(WallpaperManager.FLAG_SYSTEM)
                ?: return JSONObject().put("ok", false).put("error", "no wallpaper colors")
        val rgb = colors.primaryColor.toArgb() and 0xffffff
        return JSONObject().put("ok", true).put("color", String.format(Locale.ROOT, "#%06x", rgb))
    }
}
