// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.app.ActivityManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class MillionEngineModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("The app is not ready yet")
  private val audio: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private var interrupted: Boolean
    get() = Playback.interrupted
    set(on) { Playback.interrupted = on }
  private var focus: AudioFocusRequest? = null
  private val midi by lazy { Midi(context, { note, velocity -> sendEvent("onMidi", mapOf("note" to note, "velocity" to velocity.toDouble())) }, { names -> sendEvent("onMidiKeys", mapOf("names" to names.joinToString("\n"))) }) }
  /** The sounds of a sampler are named by address. The engine wants the way to the file, behind the fifteen numbers of its line. */
  private fun withPaths(patch: String): String = patch.split('\n').joinToString("\n") { line ->
    val at = line.indexOf(",file:")
    if (at < 0) line else line.substring(0, at + 1) + Files.path(line.substring(at + 1))
  }

  override fun definition() = ModuleDefinition {
    Name("MillionEngine")
    Events("onPlayer", "onShared", "onMidi", "onMidiKeys")

    // The card of the player, outside the app and on the lock screen.
    OnCreate { PlayerService.pressed = { what, at -> sendEvent("onPlayer", mapOf("what" to what, "at" to at.toDouble())) } }
    Function("showPlayer") { words: String -> PlayerService.show(context, words) }
    Function("hidePlayer") { PlayerService.hide(context) }
    Function("keepScreenOn") { on: Boolean -> keepScreenOn(on) }

    Function("deviceInfo") { deviceInfo() }
    Function("status") { JSONObject(Native.status()).put("interrupted", interrupted).toString() }
    Function("setEffectEnabled") { track: Int, effect: Int, on: Boolean -> Native.setEffectEnabled(track, effect, on) }
    Function("setEffectParams") { track: Int, effect: Int, params: String -> Native.setEffectParams(track, effect, params) }
    // Another app hands a file over, while this one is open or by opening it.
    OnNewIntent { intent -> Incoming.take(context, intent).let { if (it.isNotEmpty()) sendEvent("onShared", mapOf("files" to it)) } }
    Function("shared") { Incoming.take(context, appContext.currentActivity?.intent) }
    OnActivityResult { _, answer -> Cloud.answered(answer.requestCode, answer.resultCode, answer.data) }
    AsyncFunction("cloudSignIn") Coroutine { -> Cloud.signIn(appContext.throwingActivity) }
    AsyncFunction("cloudCall") Coroutine { name: String, method: String, path: String, body: String -> Cloud.call(context, name, method, path, body) }
    AsyncFunction("cloudSend") Coroutine { name: String, uri: String, type: String, id: String, meta: String -> Cloud.send(context, name, Files.path(uri), type, id, meta) }
    AsyncFunction("cloudGet") Coroutine { name: String, id: String, uri: String, md5: String -> Cloud.get(context, name, id, Files.path(uri), md5) }
    AsyncFunction("cloudFace") Coroutine { name: String, uri: String -> Cloud.face(context, name, Files.path(uri)) }
    Function("cloudShare") { Cloud.share() }
    Function("cloudStop") { Cloud.stop() }
    Function("network") { Cloud.network(context) }
    AsyncFunction("filesIn") Coroutine { uri: String -> withContext(Dispatchers.IO) { Cloud.files(Files.path(uri)) } }
    Function("setLanes") { track: Int, lanes: String -> Native.setLanes(track, lanes) }
    Function("holdKnob") { track: Int, target: String -> Native.holdKnob(track, target) }
    Function("setRoute") { track: Int, out: Int, sends: String -> Native.setRoute(track, out, sends) }
    Function("setKey") { track: Int, effect: Int, other: Int -> Native.setKey(track, effect, other) }
    Function("listen") { Native.listen() }
    Function("watchEffect") { track: Int, effect: Int -> Native.watchEffect(track, effect) }
    Function("seen") { Native.seen() }
    Function("setTrackGain") { track: Int, gain: Float -> Native.setTrackGain(track, gain) }
    Function("setTrackPan") { track: Int, pan: Float -> Native.setTrackPan(track, pan) }
    Function("setTrackSolo") { track: Int, on: Boolean -> Native.setTrackSolo(track, on) }
    Function("setTrackSafe") { track: Int, on: Boolean -> Native.setTrackSafe(track, on) }
    Function("setTimes") { track: Int, times: String -> Native.setTimes(track, times) }
    Function("setClickSound") { sound: Int -> Native.setClickSound(sound) }
    Function("setMasterGain") { gain: Float -> Native.setMasterGain(gain) }
    Function("setClick") { volume: Float -> Native.setClick(volume) }
    // The pictures of the song read where it is from one place, see SongCanvas.kt.
    Function("songAt") { frame: Double, runs: Boolean, busy: Boolean -> SongView.at(frame, runs, busy) }
    Function("songGlide") { from: Double, to: Double, ms: Double, curve: Double -> SongView.glide(from, to, ms, curve) }
    Function("songZoom") { zoom: Double -> SongView.zoom(zoom) }
    Function("songSung") { frame: Double, height: Double -> SongView.sung(frame, height) }
    Function("songStats") { SongView.stats() }
    View(SongCanvas::class) {
      Prop("scene") { view: SongCanvas, text: String -> view.scene(text) }
      Prop("curves") { view: SongCanvas, text: String -> view.curves(text) }
      Prop("still") { view: SongCanvas, on: Boolean -> view.still(on) }
    }
    View(GlassUnder::class) { Prop("name") { view: GlassUnder, name: String -> view.name(name) } }
    View(GlassPane::class) {
      Prop("of") { view: GlassPane, name: String -> view.of(name) }
      Prop("corner") { view: GlassPane, x: Float -> view.corner(x) }
      Prop("tint") { view: GlassPane, x: Int -> view.tint(x) }
      Prop("soft") { view: GlassPane, x: Float -> view.soft(x) }
      Prop("lens") { view: GlassPane, x: Float -> view.lens(x) }
    }
    Function("scrubTo") { frame: Double -> Native.scrubTo(frame.toLong()) }
    Function("pitchProgress") { Native.pitchProgress() }
    Function("setMeter") { track: Int -> Native.setMeter(track) }
    Function("clearOver") { Native.clearOver() }
    Function("trackPeaks") { Native.trackPeaks() }
    Function("levels") { Native.levels() }
    Function("setLoop") { from: Double, to: Double -> Native.setLoop(from.toLong(), to.toLong()) }
    Function("setInputDevice") { id: Int -> Native.setInputDevice(id) }
    Function("inputs") { inputs() }
    Function("setTrackMute") { track: Int, on: Boolean -> Native.setTrackMute(track, on) }
    Function("exportProgress") { Native.exportProgress() }
    Function("exportBegin") { Native.exportBegin() }
    Function("treatProgress") { Native.treatProgress() }
    Function("treatCancel") { Native.treatCancel() }
    Function("setFullScreen") { on: Boolean -> setFullScreen(on) }
    Function("feel") { kind: String -> feel(kind) }
    Function("exportCancel") { Native.exportCancel() }

    // Anything that opens a device or touches storage runs off the UI thread.
    AsyncFunction("setPerformance") Coroutine { tracks: Int, bursts: Int, prefetchMs: Int, bits: Int ->
      withContext(Dispatchers.IO) { Native.setPerformance(tracks, bursts, prefetchMs, bits) }
    }
    AsyncFunction("setSong") Coroutine { json: String ->
      withContext(Dispatchers.IO) { Native.withSong(json) { Native.setSong(it) } }
    }
    AsyncFunction("play") Coroutine { from: Double ->
      withContext(Dispatchers.IO) { begin(); Native.play(from.toLong()) }
    }
    AsyncFunction("scrubReady") Coroutine { from: Double ->
      withContext(Dispatchers.IO) { Native.scrubReady(from.toLong()) }
    }
    AsyncFunction("hearClick") Coroutine { volume: Float, bpm: Double, beatsPerBar: Int ->
      withContext(Dispatchers.IO) { begin(); Native.hearClick(volume, bpm, beatsPerBar) }
    }
    AsyncFunction("scrubStart") Coroutine { from: Double ->
      withContext(Dispatchers.IO) { Native.scrubStart(from.toLong()) }
    }
    AsyncFunction("record") Coroutine { uri: String, from: Double, countInBars: Int, rounds: Boolean ->
      withContext(Dispatchers.IO) { begin(); Native.record(Files.path(uri), from.toLong(), countInBars, rounds) }
    }
    AsyncFunction("stop") Coroutine { ->
      withContext(Dispatchers.IO) { Native.stop().also { end() } }
    }
    AsyncFunction("measureDelay") Coroutine { ->
      withContext(Dispatchers.IO) { begin(); Native.measureDelay().also { end() } }
    }
    AsyncFunction("setEffects") Coroutine { track: Int, lines: String, lanes: String ->
      withContext(Dispatchers.IO) { Native.setEffects(track, lines, lanes) }
    }
    AsyncFunction("effectCost") Coroutine { type: String ->
      withContext(Dispatchers.Default) { Native.effectCost(type) }
    }
    Function("setMouth") { gain: Float, track: Int -> Native.setMouth(gain, track) }
    AsyncFunction("rehearse") Coroutine { ->
      withContext(Dispatchers.IO) { begin(); Native.rehearse() }
    }
    AsyncFunction("listenStart") Coroutine { ->
      withContext(Dispatchers.IO) { begin(); Native.listenStart() }
    }
    AsyncFunction("measureMix") Coroutine { json: String, whole: Boolean ->
      withContext(Dispatchers.IO) { Native.withSong(json) { Native.measureMix(it, whole) } }
    }
    AsyncFunction("measureLevels") Coroutine { json: String ->
      withContext(Dispatchers.IO) { Native.withSong(json) { Native.measureLevels(it) } }
    }
    AsyncFunction("measureTone") Coroutine { json: String, whole: Boolean ->
      withContext(Dispatchers.IO) { Native.withSong(json) { Native.measureTone(it, whole) } }
    }
    // ---- Instruments ----
    AsyncFunction("holdInstrument") Coroutine { patch: String, help: String, track: Int ->
      withContext(Dispatchers.IO) { begin(); Native.holdInstrument(withPaths(patch), help, track) }
    }
    AsyncFunction("playOn") Coroutine { from: Double, bars: Int ->
      withContext(Dispatchers.IO) { begin(); Native.playOn(from.toLong(), bars) }
    }
    AsyncFunction("dropInstrument") Coroutine { ->
      withContext(Dispatchers.IO) { Native.dropInstrument() }
    }
    Function("press") { note: Int, velocity: Double -> Native.press(note, velocity.toFloat()) }
    Function("liftAll") { Native.liftAll() }
    Function("loopNotes") { notes: String, frames: Double, origin: Double -> Native.loopNotes(notes, frames.toLong(), origin.toLong()) }
    Function("loopStop") { Native.loopStop() }
    Function("loopAt") { Native.loopAt().toDouble() }
    Function("handGain") { gain: Double -> Native.handGain(gain.toFloat()) }
    Function("writeDown") { on: Boolean -> Native.writeDown(on) }
    Function("playedNotes") { Native.playedNotes() }
    Function("midiStart") { midi.start() }
    Function("midiStop") { midi.stop() }
    Function("midiShift") { by: Int -> midi.shift = by }

    // Hits, slices, warp and chords. `numbers` and `list` as each of them needs them.
    AsyncFunction("craft") Coroutine { kind: String, source: String, target: String, settings: String ->
      withContext(Dispatchers.IO) {
        val s = JSONObject(settings)
        val n = s.getJSONArray("numbers")
        Native.craft(kind, Files.path(source), Files.path(target), LongArray(n.length()) { n.getLong(it) }, s.getDouble("step"), if (kind == "notes") withPaths(s.getString("list")) else s.getString("list"))
      }
    }
    AsyncFunction("exportWav") Coroutine { json: String, uri: String, bits: Int ->
      withContext(Dispatchers.IO) { Native.withSong(json) { Native.exportWav(it, Files.path(uri), bits) } }
    }
    AsyncFunction("encodeM4a") Coroutine { wav: String, uri: String, bitrate: Int ->
      withContext(Dispatchers.IO) { M4aExporter.encode(Files.path(wav), Files.path(uri), bitrate) }
    }
    AsyncFunction("encodeMp3") Coroutine { wav: String, uri: String, kbps: Int, title: String, cover: String ->
      withContext(Dispatchers.IO) { Native.encodeMp3(Files.path(wav), Files.path(uri), kbps, title.toByteArray(Charsets.UTF_8), Files.path(cover)) }
    }
    AsyncFunction("finishWav") Coroutine { wav: String, uri: String, settings: String ->
      withContext(Dispatchers.IO) {
        val s = JSONObject(settings)
        Native.finishWav(Files.path(wav), Files.path(uri), s.getInt("rate"), s.getInt("channels"), s.getInt("bits"), s.getLong("from"), s.getLong("to"), s.getBoolean("normalise"))
      }
    }
    AsyncFunction("encodeAiff") Coroutine { wav: String, uri: String, bits: Int ->
      withContext(Dispatchers.IO) { Native.encodeAiff(Files.path(wav), Files.path(uri), bits) }
    }
    AsyncFunction("peaks") Coroutine { uri: String, framesPerPeak: Int ->
      withContext(Dispatchers.IO) { Native.peaks(Files.path(uri), framesPerPeak) }
    }
    AsyncFunction("peakBetween") Coroutine { uri: String, from: Double, length: Double ->
      withContext(Dispatchers.IO) { Native.peakBetween(Files.path(uri), from.toLong(), length.toLong()) }
    }
    // One text with the settings, because a function here takes at most eight values.
    AsyncFunction("treat") Coroutine { source: String, target: String, settings: String ->
      withContext(Dispatchers.IO) {
        val s = JSONObject(settings)
        Native.treat(Files.path(source), Files.path(target), s.getLong("from"), s.getLong("length"), s.getDouble("semitones"), s.getDouble("speed"),
          s.getBoolean("reverse"), s.getDouble("denoise").toFloat(), s.getBoolean("voice"))
      }
    }
    // `hits`: a row for each note, see parseHits.
    AsyncFunction("playPhrase") Coroutine { source: String, target: String, settings: String ->
      withContext(Dispatchers.IO) {
        val s = JSONObject(settings)
        Native.playPhrase(Files.path(source), Files.path(target), s.getLong("from"), s.getLong("length"), s.getBoolean("voice"), s.getLong("frames"), s.getString("hits"))
      }
    }
    AsyncFunction("makeSound") Coroutine { name: String, target: String, bpm: Double, beats: Int, note: Int ->
      withContext(Dispatchers.IO) { Native.makeSound(name, Files.path(target), bpm, beats, note) }
    }
    // `guide`: one clip of the other voice on each line, see parseGuide.
    AsyncFunction("alignVoice") Coroutine { settings: String, target: String ->
      withContext(Dispatchers.IO) {
        val s = JSONObject(settings)
        val clips = s.getJSONArray("guide")
        val guide = (0 until clips.length()).joinToString("") { val c = clips.getJSONObject(it); "${c.getLong("start")},${c.getLong("source")},${c.getLong("length")},${c.getDouble("gain")},${Files.path(c.getString("uri"))}\n" }
        Native.alignVoice(guide, Files.path(s.getString("voice")), longArrayOf(s.getLong("start"), s.getLong("source"), s.getLong("length")),
          floatArrayOf(s.getDouble("timing").toFloat(), s.getDouble("pitch").toFloat(), s.getDouble("loudness").toFloat()), s.optString("pins"), s.optString("leave"), Files.path(target))
      }
    }
    AsyncFunction("makeCover") Coroutine { source: String, uri: String, size: Int ->
      withContext(Dispatchers.IO) { Pictures.makeCover(context, source, Files.path(uri), size) }
    }
    AsyncFunction("setTune") Coroutine { track: Int, tune: String, edits: String ->
      withContext(Dispatchers.IO) { Native.setTune(track, tune, edits) }
    }
    AsyncFunction("findPitch") Coroutine { wav: String, target: String ->
      withContext(Dispatchers.IO) { Native.findPitch(Files.path(wav), Files.path(target)) }
    }
    AsyncFunction("notes") Coroutine { pitch: String, tune: String, edits: String ->
      withContext(Dispatchers.IO) { Native.notes(Files.path(pitch), tune, edits) }
    }
    AsyncFunction("findKey") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { Native.findKey(Files.path(uri)) }
    }
    AsyncFunction("findSungKey") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { Native.findSungKey(Files.path(uri)) }
    }
    AsyncFunction("tempo") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { Native.tempo(Files.path(uri)) }
    }
    AsyncFunction("loudness") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { Native.loudness(Files.path(uri)) }
    }
    AsyncFunction("alignAudio") Coroutine { a: String, b: String ->
      withContext(Dispatchers.IO) { Native.alignAudio(Files.path(a), Files.path(b)) }
    }
    AsyncFunction("importAudio") Coroutine { source: String, destination: String ->
      withContext(Dispatchers.IO) { AudioImporter.import(context, source, Files.path(destination)) }
    }
    AsyncFunction("inspectWav") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { Native.inspectWav(Files.path(uri)) }
    }
    AsyncFunction("writeTextSafely") Coroutine { uri: String, text: String ->
      withContext(Dispatchers.IO) { Files.writeTextSafely(Files.path(uri), text) }
    }
    AsyncFunction("saveToMusic") Coroutine { uri: String, name: String ->
      withContext(Dispatchers.IO) { Files.saveToMusic(context, Files.path(uri), name) }
    }

    AsyncFunction("packFolders") Coroutine { folders: List<String>, note: String, uri: String ->
      withContext(Dispatchers.IO) { Backup.pack(folders.map(Files::path), note, Files.path(uri)) }
    }
    AsyncFunction("unpackFolders") Coroutine { source: String, folder: String ->
      withContext(Dispatchers.IO) { Backup.unpack(context, source, Files.path(folder)) }
    }
    AsyncFunction("saveToDownloads") Coroutine { uri: String, name: String ->
      withContext(Dispatchers.IO) { Backup.saveToDownloads(context, Files.path(uri), name) }
    }

    // Coming back from another app, Android may show its bars again.
    OnActivityEntersForeground { blackWindow(); if (fullScreen) setFullScreen(true) }
    OnDestroy { PlayerService.pressed = null; runCatching { midi.stop() }; runCatching { PlayerService.hide(context) }; Native.stop(); end() }
  }

  /** Asks other apps to be quiet, and notices when a call takes over. */
  private fun begin() {
    interrupted = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focus == null) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
          AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build(),
        )
        .setOnAudioFocusChangeListener { change ->
          if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) interrupted = true
        }
        .build()
      audio.requestAudioFocus(request)
      focus = request
    }
    keepScreenOn(true)
  }

  private fun end() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { audio.abandonAudioFocusRequest(it) }
    focus = null
    keepScreenOn(false)
  }

  /**
   * Black everywhere the app itself does not draw. When the keyboard opens,
   * Android shows strips of the window behind the app, beside the camera and
   * behind its own bars, and they are white unless told otherwise.
   */
  private fun blackWindow() {
    val window = appContext.currentActivity?.window ?: return
    window.decorView.post {
      window.setBackgroundDrawable(ColorDrawable(Color.BLACK))
      @Suppress("DEPRECATION")
      window.statusBarColor = Color.TRANSPARENT
      @Suppress("DEPRECATION")
      window.navigationBarColor = Color.TRANSPARENT
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) { window.isStatusBarContrastEnforced = false; window.isNavigationBarContrastEnforced = false }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        // White signs on our black, never dark signs on a light strip.
        window.insetsController?.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS)
        window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
      }
    }
  }

  private var fullScreen = false
  /** Hides Android's own bars. A swipe from the edge shows them for a moment. */
  private fun setFullScreen(on: Boolean) {
    fullScreen = on
    blackWindow()
    val window = appContext.currentActivity?.window ?: return
    window.decorView.post {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bars = window.insetsController ?: return@post
        bars.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (on) bars.hide(WindowInsets.Type.systemBars()) else bars.show(WindowInsets.Type.systemBars())
      } else {
        @Suppress("DEPRECATION")
        val hidden = View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = if (on) window.decorView.systemUiVisibility or hidden else window.decorView.systemUiVisibility and hidden.inv()
      }
    }
  }

  /** A small tick under the finger. Android's own, so it follows the user's settings and needs no permission. */
  private fun feel(kind: String) {
    val view = appContext.currentActivity?.window?.decorView ?: return
    val type = when (kind) {
      "lift" -> HapticFeedbackConstants.LONG_PRESS
      "press" -> HapticFeedbackConstants.VIRTUAL_KEY
      else -> HapticFeedbackConstants.CLOCK_TICK
    }
    view.post { view.performHapticFeedback(type) }
  }

  private fun keepScreenOn(on: Boolean) {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  /**
   * The microphones that can be recorded from right now. Bluetooth ones are
   * left out: Android only opens them in phone-call quality, and very late.
   */
  private fun inputs(): String {
    val list = JSONArray()
    val seen = mutableSetOf<String>()
    for (d in audio.getDevices(AudioManager.GET_DEVICES_INPUTS)) {
      val kind = when (d.type) {
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> "phone"
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> "earphones"
        AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
        else -> continue
      }
      // Phones list each of their own microphones. The first is the main one.
      if (seen.add(kind)) list.put(JSONObject().put("id", d.id).put("kind", kind).put("name", d.productName?.toString() ?: ""))
    }
    return list.toString()
  }

  private fun deviceInfo(): String {
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memory = ActivityManager.MemoryInfo().also { manager.getMemoryInfo(it) }
    val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type }
    val bluetooth = setOf(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 26, 27)
    val wired = setOf(
      AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE,
    )
    return JSONObject()
      .put("maker", Build.MANUFACTURER).put("model", Build.MODEL)
      .put("android", Build.VERSION.RELEASE).put("api", Build.VERSION.SDK_INT)
      .put("cores", Runtime.getRuntime().availableProcessors())
      .put("memoryMb", memory.totalMem / (1024 * 1024))
      .put("freeMemoryMb", memory.availMem / (1024 * 1024))
      .put("lowMemoryDevice", manager.isLowRamDevice)
      .put("freeStorageMb", File(context.filesDir.path).usableSpace / (1024 * 1024))
      .put("lowLatencyFeature", context.packageManager.hasSystemFeature("android.hardware.audio.low_latency"))
      .put("nativeBurst", audio.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER) ?: "")
      .put("nativeRate", audio.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE) ?: "")
      .put("headphones", if (outputs.any { it in bluetooth }) "bluetooth" else if (outputs.any { it in wired }) "wired" else "none")
      .toString()
  }
}
