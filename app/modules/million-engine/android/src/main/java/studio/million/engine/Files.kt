// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

internal object Files {
  /** Accepts "file:///a/b%20c.wav" or "/a/b c.wav". */
  fun path(uri: String): String =
    if (uri.startsWith("file:")) Uri.parse(uri).path ?: throw IOException("Bad file address: $uri") else uri

  /**
   * Replaces a text file in one step. If the phone dies half way, either the
   * old or the new version is there, never half of one. The previous version
   * is kept beside it as ".bak".
   */
  @Synchronized
  fun writeTextSafely(path: String, text: String) {
    val target = File(path)
    val temp = File("$path.tmp")
    FileOutputStream(temp).use {
      it.write(text.toByteArray(Charsets.UTF_8))
      it.flush()
      it.fd.sync()
    }
    if (target.exists()) target.copyTo(File("$path.bak"), overwrite = true)
    if (!temp.renameTo(target)) throw IOException("Cannot save $path")
  }

  /** Copies a finished song to Music/Million Studio, where other apps see it. */
  fun saveToMusic(context: Context, path: String, name: String): String {
    val source = File(path)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.Audio.Media.DISPLAY_NAME, name)
        put(MediaStore.Audio.Media.MIME_TYPE, when (name.substringAfterLast('.')) {
          "m4a" -> "audio/mp4"
          "mp3" -> "audio/mpeg"
          "aiff" -> "audio/x-aiff"
          else -> "audio/x-wav"
        })
        put(MediaStore.Audio.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MUSIC}/Million Studio")
        put(MediaStore.Audio.Media.IS_PENDING, 1)
      }
      val uri = resolver.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
        ?: throw IOException("Android refused to create the music file")
      try {
        resolver.openOutputStream(uri)!!.use { out -> source.inputStream().use { it.copyTo(out) } }
        resolver.update(uri, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) {
        resolver.delete(uri, null, null)
        throw e
      }
      return "Music/Million Studio/$name"
    }
    // Android 9 and older would need a wide storage permission for the shared
    // folder, so the app's own visible folder is used instead.
    val folder = File(context.getExternalFilesDir(Environment.DIRECTORY_MUSIC), "Million Studio").apply { mkdirs() }
    val copy = File(folder, name)
    source.copyTo(copy, overwrite = true)
    return copy.path
  }
}
