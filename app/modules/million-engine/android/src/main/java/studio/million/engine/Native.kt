// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import org.json.JSONObject

/** The C++ engine. Every function here is implemented in bridge.cpp. */
internal object Native {
  init { System.loadLibrary("millionengine") }

  external fun songNew(masterGain: Float, bpm: Double, beatsPerBar: Int, click: Float): Long
  external fun songFree(song: Long)
  external fun songTrack(song: Long, gain: Float, pan: Float, mute: Boolean, solo: Boolean)
  external fun songClip(song: Long, path: String, start: Long, sourceStart: Long, length: Long, gain: Float, fadeIn: Long, fadeOut: Long, inShape: Int, outShape: Int)
  external fun songTune(song: Long, tune: String)
  external fun songSung(song: Long, pitch: String, edits: String)
  external fun songRoute(song: Long, kind: Int, out: Int, sends: String, lanes: String)
  external fun songEffect(song: Long, type: String, enabled: Boolean, key: Int)
  external fun songParam(song: Long, key: String, value: Float)
  external fun songMaster(song: Long, type: String, enabled: Boolean)
  external fun songMasterParam(song: Long, key: String, value: Float)

  external fun songMasterLanes(song: Long, lanes: String)

  external fun setPerformance(tracks: Int, bursts: Int, prefetchMs: Int, bits: Int): String
  external fun setSong(song: Long): String
  external fun play(from: Long): String
  external fun record(path: String, from: Long, countInBars: Int, rounds: Boolean): String
  external fun stop(): String
  external fun status(): String
  external fun setEffectEnabled(track: Int, effect: Int, on: Boolean): Boolean
  external fun setEffectParams(track: Int, effect: Int, params: String): Boolean
  external fun setEffects(track: Int, lines: String, lanes: String): Boolean
  external fun setLanes(track: Int, lanes: String): Boolean
  external fun holdKnob(track: Int, target: String): Boolean
  external fun setRoute(track: Int, out: Int, sends: String): Boolean
  external fun setKey(track: Int, effect: Int, other: Int): Boolean
  external fun watchEffect(track: Int, effect: Int)
  external fun seen(): String
  external fun effectCost(type: String): Double
  external fun setMouth(gain: Float, track: Int)
  external fun rehearse(): String
  external fun listenStart(): String
  external fun listen(): String
  external fun measureMix(song: Long, whole: Boolean): String
  external fun setTrackGain(track: Int, gain: Float): Boolean
  external fun setTrackPan(track: Int, pan: Float): Boolean
  external fun setTrackSolo(track: Int, on: Boolean): Boolean
  external fun setTrackSafe(track: Int, on: Boolean): Boolean
  external fun setTimes(track: Int, times: String): Boolean
  external fun setClickSound(sound: Int)
  external fun hearClick(volume: Float, bpm: Double, beatsPerBar: Int): String
  external fun scrubReady(from: Long)
  external fun measureLevels(song: Long): String
  external fun measureTone(song: Long, whole: Boolean): String
  external fun holdInstrument(patch: String, help: String, track: Int): String
  external fun dropInstrument()
  external fun playOn(from: Long, bars: Int): String
  external fun press(note: Int, velocity: Float)
  external fun liftAll()
  external fun loopNotes(notes: String, frames: Long, origin: Long): Boolean
  external fun loopStop()
  external fun loopAt(): Long
  external fun handGain(gain: Float)
  external fun writeDown(on: Boolean)
  external fun playedNotes(): String
  external fun craft(kind: String, source: String, target: String, numbers: LongArray, step: Double, list: String): String
  external fun alignVoice(guide: String, voice: String, place: LongArray, shares: FloatArray, pins: String, leave: String, target: String): String
  external fun songMore(song: Long, safe: Boolean, times: String)
  external fun setMasterGain(gain: Float): Boolean
  external fun setClick(volume: Float): Boolean
  external fun scrubStart(from: Long): String
  external fun scrubTo(frame: Long)
  external fun setTune(track: Int, tune: String, edits: String): Boolean
  external fun findPitch(wav: String, target: String): String
  external fun pitchProgress(): Float
  external fun notes(pitch: String, tune: String, edits: String): String
  external fun findKey(path: String): String
  external fun findSungKey(pitch: String): String
  external fun setMeter(track: Int)
  external fun clearOver()
  external fun trackPeaks(): String
  external fun levels(): String
  external fun setLoop(from: Long, to: Long)
  external fun setInputDevice(id: Int)
  external fun setTrackMute(track: Int, on: Boolean): Boolean
  external fun measureDelay(): String
  external fun exportProgress(): Float
  external fun exportCancel()
  external fun exportBegin()
  external fun exportStep(share: Float): Boolean
  external fun exportWav(song: Long, path: String, bits: Int): String

  external fun importOpen(path: String, rate: Int, channels: Int): Long
  external fun importWrite(writer: Long, buffer: java.nio.ByteBuffer, offset: Int, bytes: Int, channels: Int, isFloat: Boolean): Boolean
  external fun importClose(writer: Long): String
  external fun inspectWav(path: String): String

  external fun peaks(path: String, framesPerPeak: Int): String
  external fun peakBetween(path: String, from: Long, length: Long): Float
  external fun treat(source: String, target: String, from: Long, length: Long, semitones: Double, speed: Double, reverse: Boolean, denoise: Float, voice: Boolean): String
  external fun playPhrase(source: String, target: String, from: Long, length: Long, voice: Boolean, frames: Long, hits: String): String
  external fun makeSound(name: String, target: String, bpm: Double, beats: Int, note: Int): String
  external fun treatProgress(): Float
  external fun treatCancel()
  external fun loudness(path: String): String
  external fun tempo(path: String): String
  external fun finishWav(wav: String, target: String, rate: Int, channels: Int, bits: Int, from: Long, to: Long, normalise: Boolean): String
  external fun encodeAiff(wav: String, target: String, bits: Int): String
  external fun encodeMp3(wav: String, target: String, kbps: Int, title: ByteArray, cover: String): String

  external fun importFile(source: String, destination: String): String
  external fun alignAudio(a: String, b: String): String
  external fun wavOpen(path: String): Long
  external fun wavChannels(wav: Long): Int
  external fun wavRead(wav: Long, frame: Long, buffer: java.nio.ByteBuffer, frames: Int): Int
  external fun wavClose(wav: Long)

  /** Builds the engine's song from the app's JSON, uses it, and frees it. */
  fun <T> withSong(json: String, use: (Long) -> T): T {
    val root = JSONObject(json)
    val song = songNew(
      root.getDouble("masterGain").toFloat(), root.optDouble("bpm", 120.0), root.optInt("beatsPerBar", 4), root.optDouble("click", 0.0).toFloat(),
    )
    try {
      val tracks = root.getJSONArray("tracks")
      for (i in 0 until tracks.length()) {
        val t = tracks.getJSONObject(i)
        songTrack(song, t.getDouble("gain").toFloat(), t.getDouble("pan").toFloat(), t.getBoolean("mute"), t.getBoolean("solo"))
        songMore(song, t.optBoolean("safe"), t.optString("times"))
        songTune(song, t.optString("tune"))
        val sends = t.optJSONArray("sends")
        val lanes = t.optJSONArray("lanes")
        songRoute(song, when (t.optString("kind")) { "group" -> 1; "shared" -> 2; else -> 0 }, t.optInt("out", -1),
          (0 until (sends?.length() ?: 0)).joinToString("") { val s = sends!!.getJSONObject(it); "${s.getInt("to")},${s.getDouble("gain")}${if (s.optBoolean("before")) ",1" else ""};" },
          (0 until (lanes?.length() ?: 0)).joinToString("") { val l = lanes!!.getJSONObject(it); "${l.getString("target")} ${l.getString("points")}\n" })
        val clips = t.getJSONArray("clips")
        for (k in 0 until clips.length()) {
          val c = clips.getJSONObject(k)
          songClip(song, Files.path(c.getString("uri")), c.getLong("start"), c.getLong("sourceStart"), c.getLong("length"),
            c.getDouble("gain").toFloat(), c.getLong("fadeIn"), c.getLong("fadeOut"), c.optInt("inShape"), c.optInt("outShape"))
          val sung = c.optString("sung")
          if (sung.isNotEmpty()) songSung(song, Files.path(sung), c.optString("edits"))
        }
        val effects = t.getJSONArray("effects")
        for (k in 0 until effects.length()) {
          val e = effects.getJSONObject(k)
          songEffect(song, e.getString("type"), e.getBoolean("enabled"), e.optInt("key", -1))
          val params = e.getJSONObject("params")
          for (key in params.keys()) songParam(song, key, params.getDouble(key).toFloat())
        }
      }
      val whole = root.optJSONArray("master")
      for (k in 0 until (whole?.length() ?: 0)) {
        val e = whole!!.getJSONObject(k)
        songMaster(song, e.getString("type"), e.getBoolean("enabled"))
        val params = e.getJSONObject("params")
        for (key in params.keys()) songMasterParam(song, key, params.getDouble(key).toFloat())
      }
      val wholeLanes = root.optJSONArray("masterLanes")
      if ((wholeLanes?.length() ?: 0) > 0) songMasterLanes(song, (0 until wholeLanes!!.length()).joinToString("") { val l = wholeLanes.getJSONObject(it); "${l.getString("target")} ${l.getString("points")}\n" })
      return use(song)
    } finally {
      songFree(song)
    }
  }
}
