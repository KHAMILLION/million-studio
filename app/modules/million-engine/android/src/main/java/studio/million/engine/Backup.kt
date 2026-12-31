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
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import org.json.JSONObject

/**
 * Songs in one file, for keeping them somewhere else. It is an ordinary zip:
 * "backup.json" first, then the folder of each song as it is on the phone.
 */
internal object Backup {
  private const val NOTE = "backup.json"
  // What the app works out again by itself, or what was already given away.
  private val left = setOf("cache", "exports")
  // Notes about changes nobody has saved yet. They belong to this phone.
  private val notes = setOf("before.json", "discarded.json")

  fun pack(folders: List<String>, note: String, target: String) {
    val temp = File("$target.part")
    try {
      ZipOutputStream(BufferedOutputStream(FileOutputStream(temp), 1 shl 16)).use { zip ->
        zip.setLevel(Deflater.BEST_SPEED)
        zip.putNextEntry(ZipEntry(NOTE)); zip.write(note.toByteArray(Charsets.UTF_8)); zip.closeEntry()
        for (path in folders) {
          val folder = File(path)
          folder.walkTopDown().onEnter { it == folder || it.parentFile != folder || it.name !in left }.filter { it.isFile && !(it.parentFile == folder && it.name in notes) && !it.name.endsWith(".bak") && !it.name.endsWith(".tmp") && !it.name.endsWith(".part") }.forEach { file ->
            zip.putNextEntry(ZipEntry("songs/${folder.name}/${file.relativeTo(folder).invariantSeparatorsPath}"))
            FileInputStream(file).use { it.copyTo(zip, 1 shl 16) }
            zip.closeEntry()
          }
        }
      }
      if (!temp.renameTo(File(target))) throw IOException("The file could not be saved")
    } finally { temp.delete() }
  }

  private fun open(context: Context, source: String): InputStream =
    if (!source.startsWith("content:")) FileInputStream(Files.path(source)) else {
      val uri = Uri.parse(source)
      // Some apps, Google Drive among them, hand a file over in one way and not in the other.
      runCatching { context.contentResolver.openInputStream(uri) }.getOrNull()
        ?: runCatching { context.contentResolver.openTypedAssetFileDescriptor(uri, "*/*", null)?.createInputStream() }.getOrNull()
        ?: throw IOException("This file did not come through. Download it to your phone first, then open it from there.")
    }

  /** Takes everything out into `target` and returns the note. Nothing is ever written outside that folder. */
  fun unpack(context: Context, source: String, target: String): String {
    val root = File(target).apply { deleteRecursively(); mkdirs() }.canonicalFile
    var note = ""
    val input = BufferedInputStream(open(context, source), 1 shl 16)
    input.mark(8)
    val first = input.read()
    input.reset()
    // The song file that lies in Google Drive has no sounds in it, only the way to them. The app knows what to do with that.
    if (first == '{'.code) return input.use { JSONObject().put("app", "million-studio").put("loose", it.readBytes().toString(Charsets.UTF_8)).toString() }
    ZipInputStream(input).use { zip ->
      while (true) {
        val entry = zip.nextEntry ?: break
        if (entry.isDirectory) continue
        if (entry.name == NOTE) { note = zip.readBytes().toString(Charsets.UTF_8); continue }
        val file = File(root, entry.name).canonicalFile
        if (!file.path.startsWith(root.path + File.separator)) throw IOException("This file is damaged")
        file.parentFile!!.mkdirs()
        FileOutputStream(file).use { zip.copyTo(it, 1 shl 16) }
      }
    }
    if (note.isEmpty()) throw IOException("This is not a Million Studio project")
    return note
  }

  /** Puts a copy where the Files app shows it. */
  fun saveToDownloads(context: Context, path: String, name: String): String {
    val source = File(path)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val resolver = context.contentResolver
      val uri = resolver.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, name)
        put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
        put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Million Studio")
        put(MediaStore.Downloads.IS_PENDING, 1)
      }) ?: throw IOException("Android refused to create the file")
      try {
        resolver.openOutputStream(uri)!!.use { out -> source.inputStream().use { it.copyTo(out) } }
        resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) { resolver.delete(uri, null, null); throw e }
      return "Download/Million Studio/$name"
    }
    val copy = File(File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Million Studio").apply { mkdirs() }, name)
    source.copyTo(copy, overwrite = true)
    return copy.path
  }
}
