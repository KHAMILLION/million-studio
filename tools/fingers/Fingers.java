// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

import android.os.SystemClock;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.MotionEvent;
import java.lang.reflect.Method;

/**
 * Two fingers on the screen of the virtual phone. Android's own tools only
 * have one that moves at the speed of a hand. Runs as the shell user:
 * CLASSPATH=... app_process / Fingers y times milliseconds
 */
public final class Fingers {
  private static Object manager;
  private static Method inject;

  private static void send(int action, long down, float y, float left, float right, int count) throws Exception {
    final MotionEvent.PointerProperties[] who = new MotionEvent.PointerProperties[count];
    final MotionEvent.PointerCoords[] where = new MotionEvent.PointerCoords[count];
    for (int i = 0; i < count; i++) {
      who[i] = new MotionEvent.PointerProperties(); who[i].id = i; who[i].toolType = MotionEvent.TOOL_TYPE_FINGER;
      where[i] = new MotionEvent.PointerCoords(); where[i].x = i == 0 ? left : right; where[i].y = y; where[i].pressure = 1; where[i].size = 1;
    }
    final MotionEvent e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, count, who, where, 0, 0, 1, 1, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
    inject.invoke(manager, e, 0); // 0: do not wait for the app
    e.recycle();
  }

  public static void main(String[] args) throws Exception {
    final Class<?> type = Class.forName("android.hardware.input.InputManager");
    manager = type.getMethod("getInstance").invoke(null);
    inject = type.getMethod("injectInputEvent", InputEvent.class, int.class);
    final float y = Float.parseFloat(args[0]);
    final int times = Integer.parseInt(args[1]);
    final long each = Long.parseLong(args[2]);
    int moves = 0;
    for (int n = 0; n < times; n++) {
      final float from = n % 2 == 0 ? 50 : 300, to = n % 2 == 0 ? 300 : 50; // apart, and together again
      final long down = SystemClock.uptimeMillis();
      send(MotionEvent.ACTION_DOWN, down, y, 360 - from, 360 + from, 1);
      send(MotionEvent.ACTION_POINTER_DOWN | (1 << MotionEvent.ACTION_POINTER_INDEX_SHIFT), down, y, 360 - from, 360 + from, 2);
      for (long t = 0; t < each; t = SystemClock.uptimeMillis() - down) {
        final float far = from + (to - from) * t / each;
        send(MotionEvent.ACTION_MOVE, down, y, 360 - far, 360 + far, 2);
        moves++;
        Thread.sleep(8);
      }
      send(MotionEvent.ACTION_POINTER_UP | (1 << MotionEvent.ACTION_POINTER_INDEX_SHIFT), down, y, 360 - to, 360 + to, 2);
      send(MotionEvent.ACTION_UP, down, y, 360 - to, 360 + to, 1);
      Thread.sleep(40);
    }
    System.out.println("moved " + moves + " times");
  }
}
