// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject

/**
 * Lets a finished song play on when the app is not on the screen or the phone
 * is locked, with the card other players have. It never makes sound and never
 * opens the microphone: the engine plays, and this only says so to Android.
 * What is pressed on the card goes to the player in the app, which decides.
 */
class PlayerService : Service() {
  companion object {
    private const val CHANNEL = "player"
    private const val CARD = 7
    private const val REST = 10 * 60 * 1000L // a paused song keeps its card this long
    /** What the card shows, as the app sent it the last time. */
    @Volatile private var now = JSONObject()
    @Volatile private var here: PlayerService? = null
    /** Hears what was pressed: play, pause, next, prev, seek, ended, lost or closed. */
    @Volatile var pressed: ((String, Long) -> Unit)? = null

    fun show(context: Context, words: String) {
      now = JSONObject(words)
      val running = here
      if (running != null) { running.ui.post { running.refresh() }; return }
      if (!now.optBoolean("playing")) return
      val start = Intent(context, PlayerService::class.java)
      // Android refuses this when the app is not on the screen. The song plays on all the same.
      runCatching { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(start) else context.startService(start) }
    }
    fun hide(context: Context) { runCatching { context.stopService(Intent(context, PlayerService::class.java)) } }
  }

  private val ui = Handler(Looper.getMainLooper())
  private var session: MediaSession? = null
  private var picture: Bitmap? = null
  private var pictureOf = ""
  private var noisy: BroadcastReceiver? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    here = this
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Player", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC }
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
    session = MediaSession(this, "Million Studio").apply {
      setCallback(object : MediaSession.Callback() {
        override fun onPlay() = tell("play")
        override fun onPause() = tell("pause")
        override fun onSkipToNext() = tell("next")
        override fun onSkipToPrevious() = tell("prev")
        override fun onSeekTo(pos: Long) = tell("seek", pos)
        override fun onStop() = tell("pause")
      }, ui)
      isActive = true
    }
    // Earphones that are pulled out must never leave the speaker playing.
    noisy = object : BroadcastReceiver() { override fun onReceive(context: Context, intent: Intent) = tell("pause") }
    registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // The buttons on the card of older phones.
    intent?.action?.let { tell(it) }
    refresh()
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) { if (!now.optBoolean("playing")) stopSelf() }

  override fun onDestroy() {
    here = null
    ui.removeCallbacksAndMessages(null)
    noisy?.let { runCatching { unregisterReceiver(it) } }
    session?.run { isActive = false; release() }
    session = null
    super.onDestroy()
  }

  private fun tell(what: String, at: Long = 0) { pressed?.invoke(what, at) }

  /** While the app is away its own clock stands still, so the end of a song and a call are noticed here. */
  private val look = object : Runnable {
    override fun run() {
      if (!now.optBoolean("playing")) return
      val status = JSONObject(Native.status())
      when (status.optString("state")) { "ended" -> tell("ended"); "deviceLost" -> tell("lost") }
      if (Playback.interrupted) tell("lost")
      ui.postDelayed(this, 500)
    }
  }
  private val rest = Runnable { tell("closed"); stopSelf() }

  private fun refresh() {
    val card = session ?: return
    val playing = now.optBoolean("playing")
    val cover = now.optString("cover")
    val seed = now.optString("seed")
    if (pictureOf != "$cover|$seed") {
      pictureOf = "$cover|$seed"
      picture = (if (cover.isEmpty()) null else runCatching { BitmapFactory.decodeFile(Files.path(cover), BitmapFactory.Options().apply { inSampleSize = 2 }) }.getOrNull()) ?: runCatching { Pictures.drawn(seed) }.getOrNull()
    }
    card.setMetadata(MediaMetadata.Builder()
      .putString(MediaMetadata.METADATA_KEY_TITLE, now.optString("title"))
      .putString(MediaMetadata.METADATA_KEY_ARTIST, now.optString("artist"))
      .putString(MediaMetadata.METADATA_KEY_ALBUM, "Million Studio")
      .putLong(MediaMetadata.METADATA_KEY_DURATION, now.optLong("length"))
      .apply { picture?.let { putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it); putBitmap(MediaMetadata.METADATA_KEY_ART, it) } }.build())
    var can = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_SKIP_TO_PREVIOUS
    if (now.optBoolean("after")) can = can or PlaybackState.ACTION_SKIP_TO_NEXT
    card.setPlaybackState(PlaybackState.Builder().setActions(can)
      .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, now.optLong("position"), if (playing) 1f else 0f, SystemClock.elapsedRealtime()).build())
    val shown = notice(card, playing)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(CARD, shown, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(CARD, shown)
    ui.removeCallbacks(look); ui.removeCallbacks(rest)
    if (playing) ui.postDelayed(look, 500) else ui.postDelayed(rest, REST)
  }

  private fun notice(card: MediaSession, playing: Boolean): Notification {
    fun button(what: String, icon: Int, label: String): Notification.Action {
      val order = PendingIntent.getService(this, what.hashCode(), Intent(this, PlayerService::class.java).setAction(what), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      return Notification.Action.Builder(Icon.createWithResource(this, icon), label, order).build()
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    @Suppress("DEPRECATION")
    val card0 = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    return card0.setSmallIcon(R.drawable.million_sound).setContentTitle(now.optString("title")).setContentText(now.optString("artist"))
      .setLargeIcon(picture).setContentIntent(open).setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(playing).setShowWhen(false).setCategory(Notification.CATEGORY_TRANSPORT)
      .addAction(button("prev", R.drawable.million_prev, "Previous"))
      .addAction(if (playing) button("pause", R.drawable.million_pause, "Pause") else button("play", R.drawable.million_play, "Play"))
      .apply { if (now.optBoolean("after")) addAction(button("next", R.drawable.million_next, "Next")) }
      .setStyle(Notification.MediaStyle().setMediaSession(card.sessionToken).setShowActionsInCompactView(0, 1))
      .build()
  }
}

/** Whether another app or a call took the sound over. Set by the module, read by the service. */
internal object Playback { @Volatile var interrupted = false }
