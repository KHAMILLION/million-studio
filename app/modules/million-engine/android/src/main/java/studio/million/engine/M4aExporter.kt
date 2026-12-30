// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Makes an M4A (AAC) file from a finished WAV export, using the phone's own
 * encoder. It is a separate step after mixing, so an encoder problem can
 * never damage the song or the WAV.
 */
internal object M4aExporter {
  private const val WAIT_US = 10_000L

  fun encode(wavPath: String, target: String, bitrate: Int): String {
    val wav = Native.wavOpen(wavPath)
    if (wav == 0L) throw IOException("The exported song could not be read")
    val part = File("$target.part")
    var codec: MediaCodec? = null
    var muxer: MediaMuxer? = null
    var muxing = false
    var finished = false
    try {
      val channels = Native.wavChannels(wav)
      val about = JSONObject(Native.inspectWav(wavPath))
      val total = maxOf(1L, about.getLong("frames"))
      val rate = about.getInt("sampleRate")
      val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, channels).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
      }
      val encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
      codec = encoder
      encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      encoder.start()
      val out = MediaMuxer(part.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      muxer = out

      val pcm = ByteBuffer.allocateDirect(4096 * channels * 2).order(ByteOrder.nativeOrder())
      val info = MediaCodec.BufferInfo()
      var frame = 0L
      var inputDone = false
      var track = -1
      var written = 0L
      while (true) {
        if (!inputDone) {
          val slot = encoder.dequeueInputBuffer(WAIT_US)
          if (slot >= 0) {
            val input = encoder.getInputBuffer(slot)!!
            input.clear()
            val room = minOf(input.capacity(), pcm.capacity()) / (channels * 2)
            pcm.clear()
            val got = Native.wavRead(wav, frame, pcm, room)
            if (got < 0) throw IOException("The exported song could not be read")
            val time = frame * 1_000_000L / rate
            if (got == 0) {
              encoder.queueInputBuffer(slot, 0, 0, time, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              val bytes = got * channels * 2
              pcm.limit(bytes)
              input.put(pcm)
              encoder.queueInputBuffer(slot, 0, bytes, time, 0)
              frame += got
              if (!Native.exportStep((frame.toDouble() / total).toFloat())) throw IOException("Export cancelled")
            }
          }
        }
        val slot = encoder.dequeueOutputBuffer(info, WAIT_US)
        if (slot == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          if (muxing) throw IOException("The encoder changed its format half way")
          track = out.addTrack(encoder.outputFormat)
          out.start()
          muxing = true
          continue
        }
        if (slot < 0) continue
        val isSetup = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
        if (info.size > 0 && !isSetup) {
          if (!muxing) throw IOException("The encoder did not describe its output")
          val data = encoder.getOutputBuffer(slot)!!
          data.position(info.offset)
          data.limit(info.offset + info.size)
          out.writeSampleData(track, data, info)
          written += info.size
        }
        val end = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
        encoder.releaseOutputBuffer(slot, false)
        if (end) break
      }
      if (written == 0L) throw IOException("The encoder produced nothing")
      muxing = false
      out.stop()
      if (!part.renameTo(File(target))) throw IOException("The M4A file could not be saved")
      finished = true
      return JSONObject().put("ok", true).put("error", "").put("frames", frame).put("bytes", File(target).length())
        .put("encoder", encoder.name).toString()
    } finally {
      Native.wavClose(wav)
      try { codec?.stop() } catch (_: IllegalStateException) {}
      codec?.release()
      if (muxing) try { muxer?.stop() } catch (_: IllegalStateException) {}
      muxer?.release()
      if (!finished) part.delete()
    }
  }
}
