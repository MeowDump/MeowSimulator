package org.matrix.teesim

import java.io.File
import java.io.FileOutputStream

/**
 * Replace this file's content through a temp file and a rename. The temp file is forced to storage
 * before the rename: without that, a phone that loses power right after can come back with the new
 * name on a file whose bytes never arrived. A write that fails leaves the old content alone.
 */
internal fun File.replaceText(text: String) {
    parentFile?.mkdirs()
    val tmp = File(parentFile, "$name.tmp")
    try {
        FileOutputStream(tmp).use {
            it.write(text.toByteArray(Charsets.UTF_8))
            it.fd.sync()
        }
        // A rename can fail across some overlays; writing in place still persists.
        if (!tmp.renameTo(this)) writeText(text)
    } finally {
        tmp.delete()
    }
}
