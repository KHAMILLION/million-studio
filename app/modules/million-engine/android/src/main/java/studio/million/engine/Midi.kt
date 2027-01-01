// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.Context
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Handler
import android.os.Looper

/**
 * Real keys over USB. Android hands over what they say, and a pressed key goes
 * into the engine right here, without a way through the screen. The screen is
 * only told, so it can light the key.
 */
class Midi(private val context: Context, private val played: (note: Int, velocity: Float) -> Unit, private val changed: (names: List<String>) -> Unit) {
  private val manager = context.getSystemService(Context.MIDI_SERVICE) as? MidiManager
  private val hand = Handler(Looper.getMainLooper())
  private val open = HashMap<Int, Pair<MidiDevice, List<MidiOutputPort>>>()
  private val names = HashMap<Int, String>()
  private val asked = HashSet<Int>() // being opened right now
  private var on = false
  /** Added to every key, in half tones. */
  @Volatile var shift = 0

  private val watch = object : MidiManager.DeviceCallback() {
    override fun onDeviceAdded(device: MidiDeviceInfo) = take(device)
    override fun onDeviceRemoved(device: MidiDeviceInfo) { close(device.id); Native.liftAll(); tell() } // a key may have been down
  }
  // Everything here happens on one thread, the one Android reports on.
  fun start() { hand.post { begin() } }
  fun stop() { hand.post { end() } }
  private fun begin() {
    val m = manager ?: return
    if (on) { tell(); return }
    on = true
    @Suppress("DEPRECATION") m.registerDeviceCallback(watch, hand)
    @Suppress("DEPRECATION") m.devices.forEach { take(it) }
    tell()
  }
  private fun end() {
    if (!on) return
    on = false
    manager?.unregisterDeviceCallback(watch)
    open.keys.toList().forEach { close(it) }
    Native.liftAll()
  }
  private fun tell() = changed(names.values.toList())
  private fun close(id: Int) {
    names.remove(id)
    open.remove(id)?.let { (device, ports) -> ports.forEach { runCatching { it.close() } }; runCatching { device.close() } }
  }
  private fun take(info: MidiDeviceInfo) {
    // What comes out of a keyboard is an output port of it. Our own app is no keyboard.
    if (info.outputPortCount == 0 || open.containsKey(info.id) || !asked.add(info.id)) return
    manager?.openDevice(info, { device ->
      asked.remove(info.id)
      if (device == null) return@openDevice
      if (!on) { runCatching { device.close() }; return@openDevice }
      val ports = (0 until info.outputPortCount).mapNotNull { i -> device.openOutputPort(i)?.also { it.connect(Reader()) } }
      open[info.id] = device to ports
      names[info.id] = info.properties.getString(MidiDeviceInfo.PROPERTY_NAME)?.trim().orEmpty().ifEmpty { "MIDI keyboard" }
      tell()
    }, hand)
  }
  /** Reads the bytes. A message may leave its first byte out when it is the same as before, and may come in pieces. */
  private inner class Reader : MidiReceiver() {
    private var status = 0
    private var first = -1
    private val held = HashSet<Int>()
    private var pedal = false
    override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
      for (i in offset until offset + count) {
        val b = msg[i].toInt() and 0xFF
        if (b >= 0xF8) continue
        if (b >= 0x80) { status = if (b >= 0xF0) 0 else b; first = -1; continue }
        if (status == 0) continue
        val kind = status and 0xF0
        if (kind == 0xC0 || kind == 0xD0) continue
        if (first < 0) { first = b; continue }
        val a = first
        first = -1
        when (kind) {
          0x90 -> key(a, b)
          0x80 -> key(a, 0)
          0xB0 -> when (a) {
            64 -> { pedal = b >= 64; if (!pedal) { held.forEach { send(it, 0) }; held.clear() } }
            120, 123 -> { held.clear(); Native.liftAll() }
          }
        }
      }
    }
    private fun key(note: Int, velocity: Int) {
      if (velocity == 0 && pedal) { held.add(note); return }
      held.remove(note)
      send(note, velocity)
    }
    private fun send(note: Int, velocity: Int) {
      val n = note + shift
      if (n !in 0..127) return
      Native.press(n, velocity / 127f)
      played(n, velocity / 127f)
    }
  }
}
