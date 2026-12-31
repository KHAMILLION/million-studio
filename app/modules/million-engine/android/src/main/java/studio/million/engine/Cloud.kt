// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.accounts.Account
import android.accounts.AccountManager
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * The user's own Google Drive. Android itself chooses the account and asks for
 * permission, so the app never sees a password. The permission is only for
 * files this app made. All traffic goes through DriveHttp.
 */
internal object Cloud {
  const val REQUEST = 4711
  private const val SCOPE = "oauth2:https://www.googleapis.com/auth/drive.file"
  private val drive = DriveHttp(DriveHttp.GOOGLE)
  private var waiting: CompletableDeferred<Intent?>? = null

  /** What a screen of Android answered. */
  fun answered(request: Int, result: Int, data: Intent?) {
    if (request != REQUEST) return
    waiting?.complete(if (result == Activity.RESULT_OK) data ?: Intent() else null)
    waiting = null
  }
  private suspend fun ask(activity: Activity, intent: Intent): Intent? {
    waiting?.complete(null)
    val answer = CompletableDeferred<Intent?>()
    waiting = answer
    withContext(Dispatchers.Main) { activity.startActivityForResult(intent, REQUEST) }
    return answer.await()
  }

  /** Lets the user pick an account and say yes. Returns its address, or nothing when they changed their mind. */
  suspend fun signIn(activity: Activity): String {
    val picked = ask(activity, AccountManager.newChooseAccountIntent(null, null, arrayOf("com.google"), null, null, null, null)) ?: return ""
    val name = picked.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) ?: return ""
    // The first try brings the question of Google, the second one the key.
    for (i in 0..2) {
      val got = key(activity, name)
      if (got.getString(AccountManager.KEY_AUTHTOKEN) != null) return name
      @Suppress("DEPRECATION") val question = got.getParcelable<Intent>(AccountManager.KEY_INTENT) ?: throw IOException("Google gave no permission")
      question.flags = question.flags and Intent.FLAG_ACTIVITY_NEW_TASK.inv()
      ask(activity, question) ?: return ""
    }
    throw IOException("Google gave no permission")
  }
  private suspend fun key(context: Context, name: String): Bundle = withContext(Dispatchers.IO) {
    AccountManager.get(context).getAuthToken(Account(name, "com.google"), SCOPE, Bundle(), false, null, null).result
  }
  /** Runs something with the user's key. An old key is changed for a new one, once. */
  private suspend fun <T> withKey(context: Context, name: String, work: (String) -> T): T {
    for (again in listOf(true, false)) {
      val token = key(context, name).getString(AccountManager.KEY_AUTHTOKEN) ?: throw IOException("SIGN_IN")
      try { return withContext(Dispatchers.IO) { work(token) } }
      catch (e: DriveHttp.Refused) {
        if (e.status != 401) throw IOException("${e.status} ${e.reason}: ${e.message}")
        AccountManager.get(context).invalidateAuthToken("com.google", token)
        if (!again) throw IOException("SIGN_IN")
      }
    }
    throw IOException("SIGN_IN")
  }

  suspend fun call(context: Context, name: String, method: String, path: String, body: String): String { drive.begin(); return withKey(context, name) { drive.call(it, method, path, body) } }
  /** The address of an unfinished upload is remembered, so a big file does not begin again. */
  suspend fun send(context: Context, name: String, path: String, type: String, id: String, meta: String): String {
    val file = File(path)
    val book = context.getSharedPreferences("uploads", Context.MODE_PRIVATE)
    val page = "$id|${file.path}|${file.length()}|${file.lastModified()}"
    drive.begin()
    return withKey(context, name) { token ->
      drive.send(token, file, type, id, meta, book.getString(page, null)) { book.edit().putString(page, it).apply() }
    }.also { book.edit().remove(page).apply() }
  }
  suspend fun get(context: Context, name: String, id: String, target: String, md5: String) {
    drive.begin()
    File(target).parentFile!!.mkdirs()
    withKey(context, name) { drive.get(it, id, File(target), md5) }
  }
  /** The picture of the account. It has its own connection, so it never gets in the way of a song. */
  suspend fun face(context: Context, name: String, target: String): Boolean { File(target).parentFile!!.mkdirs(); return withKey(context, name) { DriveHttp(DriveHttp.GOOGLE).face(it, File(target)) } }
  fun share(): Double = drive.share()
  fun stop() = drive.stop()
  /** "none", "wifi" when it costs nothing, or "mobile". */
  fun network(context: Context): String {
    val all = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val now = all.getNetworkCapabilities(all.activeNetwork ?: return "none") ?: return "none"
    if (!now.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "none"
    return if (now.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) "wifi" else "mobile"
  }
  /** Every file of a folder with its size, for comparing. */
  fun files(folder: String): String {
    val root = File(folder)
    val out = JSONObject()
    if (root.isDirectory) root.walkTopDown().onEnter { it == root || it.parentFile != root || it.name !in setOf("cache", "exports") }
      .filter { it.isFile && it.extension !in setOf("bak", "tmp", "part") }.forEach { out.put(it.relativeTo(root).invariantSeparatorsPath, it.length()) }
    return out.toString()
  }
}
