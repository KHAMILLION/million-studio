// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject

/**
 * What other apps hand over: a sound, a video or a song file, from the share
 * menu or by tapping the file. Only its address and name are read here.
 */
internal object Incoming {
  private const val USED = "million.used"

  /** The files of an intent as JSON, or nothing. Each intent counts once. */
  fun take(context: Context, intent: Intent?): String = runCatching {
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0 || intent.getBooleanExtra(USED, false)) return ""
    val files = when (intent.action) {
      Intent.ACTION_SEND -> listOfNotNull(stream(intent) as? Uri)
      Intent.ACTION_SEND_MULTIPLE -> streams(intent)
      Intent.ACTION_VIEW -> listOfNotNull(intent.data)
      else -> emptyList()
    }.filter { it.scheme == "content" && it.authority?.startsWith(context.packageName) != true }
    if (files.isEmpty()) return ""
    intent.putExtra(USED, true)
    JSONArray(files.take(MOST).map { JSONObject().put("uri", it.toString()).put("name", nameOf(context, it)).put("type", context.contentResolver.getType(it) ?: intent.type ?: "") }).toString()
  }.getOrDefault("")

  @Suppress("DEPRECATION")
  private fun stream(intent: Intent): Any? = intent.getParcelableExtra(Intent.EXTRA_STREAM)
  @Suppress("DEPRECATION")
  private fun streams(intent: Intent): List<Uri> = intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.filterNotNull() ?: emptyList()

  private fun nameOf(context: Context, uri: Uri): String = runCatching {
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
  }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: ""

  private const val MOST = 24
}
