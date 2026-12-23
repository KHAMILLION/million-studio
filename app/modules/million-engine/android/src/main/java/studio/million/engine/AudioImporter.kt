// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * Turns an audio or video file into a project WAV file. This has nothing to
 * do with Oboe, which only plays and records.
 *
 * MP3 and WAV are read by our own code (media_file.cpp), which gives the same
 * result on every phone. M4A, video sound, Ogg and FLAC use Android's
 * decoders. Those differ between phones, so the app's self test checks them.
 */
internal object AudioImporter {
  fun import(context: Context, uri: String, destination: String): String {
    val own = withLocalCopy(context, uri) { JSONObject(Native.importFile(it, destination)) }
    if (own != null && own.getBoolean("handled")) return own.toString()
    return JSONObject(decodeWithAndroid(context, uri, destination)).put("decoder", "android").toString()
  }

  /** Our own reader needs a real file. Video goes straight to Android. */
  private fun <T> withLocalCopy(context: Context, uri: String, use: (String) -> T): T? {
    if (uri.startsWith("file:") || uri.startsWith("/")) return use(Files.path(uri))
    val source = Uri.parse(uri)
    if (context.contentResolver.getType(source)?.startsWith("video/") == true) return null
    val copy = File.createTempFile("import", null, context.cacheDir)
    try {
      val input = context.contentResolver.openInputStream(source) ?: throw IOException("The file could not be opened")
      input.use { from -> copy.outputStream().use { from.copyTo(it) } }
      return use(copy.path)
    } finally {
      copy.delete()
    }
  }

  private fun decodeWithAndroid(context: Context, uri: String, destination: String): String {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    var writer = 0L
    var finished = false
    try {
      extractor.setDataSource(context, Uri.parse(uri), null)
      val index = (0 until extractor.trackCount).firstOrNull {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      } ?: throw IOException("This file has no sound in it")
      extractor.selectTrack(index)
      val format = extractor.getTrackFormat(index)
      val decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
      codec = decoder
      decoder.configure(format, null, null, 0)
      decoder.start()

      val info = MediaCodec.BufferInfo()
      var channels = 0
      var isFloat = false
      var inputDone = false
      while (true) {
        if (!inputDone) {
          val slot = decoder.dequeueInputBuffer(10_000)
          if (slot >= 0) {
            val size = extractor.readSampleData(decoder.getInputBuffer(slot)!!, 0)
            if (size < 0) {
              decoder.queueInputBuffer(slot, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              decoder.queueInputBuffer(slot, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val slot = decoder.dequeueOutputBuffer(info, 10_000)
        if (slot < 0) continue
        if (info.size > 0) {
          if (writer == 0L) {
            // Read from the decoder, not the file: some files state one rate
            // and decode to another.
            val out = decoder.outputFormat
            channels = out.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            isFloat = out.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
              out.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
            writer = Native.importOpen(destination, out.getInteger(MediaFormat.KEY_SAMPLE_RATE), channels)
            if (writer == 0L) throw IOException("This kind of audio is not supported")
          }
          if (!Native.importWrite(writer, decoder.getOutputBuffer(slot)!!, info.offset, info.size, channels, isFloat)) {
            throw IOException("The audio could not be saved. Storage may be full.")
          }
        }
        decoder.releaseOutputBuffer(slot, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
      if (writer == 0L) throw IOException("No sound could be read from this file")
      val result = Native.importClose(writer)
      writer = 0L
      finished = true
      return result
    } finally {
      if (writer != 0L) Native.importClose(writer)
      if (!finished) File(destination).delete()
      try { codec?.stop() } catch (_: IllegalStateException) {}
      codec?.release()
      extractor.release()
    }
  }
}
