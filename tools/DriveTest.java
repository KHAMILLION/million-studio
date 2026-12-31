// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine;

import java.io.File;
import java.nio.file.Files;

// Run by tools/drive_test.py: one order for each run, so every try begins anew.
public class DriveTest {
  public static void main(String[] a) throws Exception {
    DriveHttp d = new DriveHttp(a[0]);
    d.begin();
    try {
      switch (a[1]) {
        case "call": System.out.print(d.call(a[2], a[3], a[4], a.length > 5 ? a[5] : "")); break;
        case "send": System.out.print(d.send(a[2], new File(a[3]), "audio/wav", a[4], a[5], a.length > 6 ? a[6] : "", x -> System.err.println("KEEP " + x))); break;
        case "get": d.get(a[2], a[3], new File(a[4]), a[5]); System.out.print(DriveHttp.sum(new File(a[4]))); break;
        case "face": System.out.print(d.face(a[2], new File(a[3]))); break;
        case "stop": new Thread(() -> { try { Thread.sleep(300); } catch (InterruptedException e) { } d.stop(); }).start(); d.send(a[2], new File(a[3]), "audio/wav", "", "{}", "", x -> { }); break;
      }
    } catch (DriveHttp.Refused e) { System.out.print("REFUSED " + e.status + " " + e.reason); } catch (Exception e) { System.out.print("PROBLEM " + e.getMessage()); }
  }
}
