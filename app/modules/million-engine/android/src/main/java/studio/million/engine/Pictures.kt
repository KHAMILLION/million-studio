// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import android.net.Uri
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

internal object Pictures {
  /** The cover of a song that has no picture of its own. The same bars as in the app (ui/Cover.tsx), worked out from its id. */
  fun drawn(seed: String): Bitmap {
    val size = 512f
    val bars = 7
    var n = 7L
    for (c in seed) n = (n * 31 + c.code) % 1000003
    val picture = Bitmap.createBitmap(size.toInt(), size.toInt(), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(picture).apply { drawColor(Color.parseColor("#1C1F1B")) }
    val brush = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#66FF00"); strokeWidth = size * 0.05f; strokeCap = Paint.Cap.ROUND }
    val wide = size * 0.6f
    for (i in 0 until bars) {
      n = (n * 1103 + 377) % 1000003
      val high = size * 0.46f * (0.25f + 0.75f * ((n % 100) / 100f)) / 2
      val x = (size - wide) / 2 + wide / bars * (i + 0.5f)
      canvas.drawLine(x, size / 2 - high, x, size / 2 + high, brush)
    }
    return picture
  }

  /** Turns any picture into a square cover: its middle, upright, as a JPEG. */
  fun makeCover(context: Context, source: String, path: String, size: Int) {
    val uri = Uri.parse(source)
    fun <T> open(use: (InputStream) -> T): T = (context.contentResolver.openInputStream(uri) ?: throw IOException("This picture cannot be opened")).use(use)
    val about = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open { BitmapFactory.decodeStream(it, null, about) }
    if (about.outWidth <= 0) throw IOException("This file is not a picture the phone can read")
    // Large photos are read at a fraction of their size, to spare memory.
    val options = BitmapFactory.Options().apply { inSampleSize = 1 }
    while (minOf(about.outWidth, about.outHeight) / (options.inSampleSize * 2) >= size) options.inSampleSize *= 2
    val picture = open { BitmapFactory.decodeStream(it, null, options) } ?: throw IOException("This picture is damaged")
    // Phones store photos sideways and note how to turn them.
    val turn = try {
      when (open { ExifInterface(it) }.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f }
    } catch (_: Exception) { 0f }
    val side = minOf(size, minOf(picture.width, picture.height))
    val scale = side.toFloat() / minOf(picture.width, picture.height)
    val cover = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    Canvas(cover).apply {
      drawColor(Color.BLACK)
      drawBitmap(picture, Matrix().apply {
        postTranslate(-picture.width / 2f, -picture.height / 2f); postScale(scale, scale); postRotate(turn); postTranslate(side / 2f, side / 2f)
      }, Paint(Paint.FILTER_BITMAP_FLAG))
    }
    val target = File(path).apply { parentFile?.mkdirs() }
    val temp = File("$path.tmp")
    FileOutputStream(temp).use { if (!cover.compress(Bitmap.CompressFormat.JPEG, 90, it)) throw IOException("The cover could not be saved"); it.fd.sync() }
    picture.recycle(); cover.recycle()
    if (!temp.renameTo(target)) throw IOException("The cover could not be saved")
  }
}
