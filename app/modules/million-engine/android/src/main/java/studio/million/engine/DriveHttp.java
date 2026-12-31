// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

package studio.million.engine;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The only code of the app that uses the internet. It talks to one address,
 * Google Drive, and only with the user's own permission. Plain Java, so that
 * tools/drive_test.py can try it on any computer.
 */
final class DriveHttp {
  /** Drive answered with a no. `reason` is Google's own short word for it. */
  static final class Refused extends IOException {
    final int status;
    final String reason;
    Refused(int status, String body) { super("Google Drive answered " + status + (find(body, "message").isEmpty() ? "" : ": " + find(body, "message"))); this.status = status; reason = find(body, "reason"); }
  }
  interface Keep { void at(String address); }

  static final String GOOGLE = "https://www.googleapis.com";
  private static final int PIECE = 4 << 20;  // Drive wants multiples of 256 KB
  private final String host;
  private volatile boolean stopped;
  private volatile long done, all;
  DriveHttp(String host) { this.host = host; }

  void stop() { stopped = true; }
  void begin() { stopped = false; done = 0; all = 0; }
  /** How much of the file that is on its way is through, 0 to 1. */
  double share() { return all > 0 ? (double) done / (double) all : 0; }

  private static String find(String json, String key) {
    Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\"([^\"]*)\"").matcher(json == null ? "" : json);
    return m.find() ? m.group(1) : "";
  }
  private void check() throws IOException { if (stopped) throw new InterruptedIOException("Stopped"); }
  private HttpURLConnection open(String address, String method, String token) throws IOException {
    check();
    // Uploads go on at an address that Google gives. It has to be Google's own.
    if (!address.startsWith(host + "/")) throw new IOException("Not an address of Google Drive");
    HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
    c.setConnectTimeout(20000); c.setReadTimeout(60000); c.setInstanceFollowRedirects(false); c.setUseCaches(false);
    // This class of Java does not know PATCH, and Google accepts it this way.
    if (method.equals("PATCH")) { c.setRequestMethod("POST"); c.setRequestProperty("X-HTTP-Method-Override", "PATCH"); } else c.setRequestMethod(method);
    if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
    return c;
  }
  private static String text(HttpURLConnection c) throws IOException {
    InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream();
    if (in == null) return "";
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] b = new byte[16384];
    try { for (int n; (n = in.read(b)) > 0;) out.write(b, 0, n); } finally { in.close(); }
    return new String(out.toByteArray(), StandardCharsets.UTF_8);
  }
  private static String fine(HttpURLConnection c) throws IOException {
    int status = c.getResponseCode();
    String body = text(c);
    if (status < 200 || status > 299) throw new Refused(status, body);
    return body;
  }
  private static void json(HttpURLConnection c, String body) throws IOException {
    byte[] b = body.getBytes(StandardCharsets.UTF_8);
    c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json; charset=UTF-8"); c.setFixedLengthStreamingMode(b.length);
    try (OutputStream o = c.getOutputStream()) { o.write(b); }
  }
  static final String WHO = "/drive/v3/about?fields=user(photoLink)";
  /** One short question. `path` begins with /drive/v3/files, or asks who this is. */
  String call(String token, String method, String path, String body) throws IOException {
    if (!path.startsWith("/drive/v3/files") && !path.equals(WHO)) throw new IOException("Not a question for Google Drive");
    HttpURLConnection c = open(host + path, method, token);
    try { if (body != null && !body.isEmpty()) json(c, body); return fine(c); } finally { c.disconnect(); }
  }

  /**
   * Sends a file in pieces. When the network goes away it asks how far it got
   * and carries on from there, also with the address of an earlier try.
   * Afterwards Google's checksum is compared with our own.
   */
  String send(String token, File file, String type, String id, String meta, String earlier, Keep keep) throws IOException {
    all = file.length(); done = 0;
    String address = earlier == null || earlier.isEmpty() ? null : earlier;
    long at = 0;
    if (address != null) {
      try { at = reached(address, token); } catch (Refused e) { address = null; }
      if (at < 0) return verified(finished, file);
    }
    if (address == null) {
      String q = "?uploadType=resumable&fields=id,md5Checksum,size";
      HttpURLConnection c = open(host + "/upload/drive/v3/files" + (id == null || id.isEmpty() ? "" : "/" + id) + q, id == null || id.isEmpty() ? "POST" : "PATCH", token);
      try {
        c.setRequestProperty("X-Upload-Content-Type", type); c.setRequestProperty("X-Upload-Content-Length", String.valueOf(all));
        json(c, meta); fine(c); address = c.getHeaderField("Location");
      } finally { c.disconnect(); }
      if (address == null) throw new IOException("Google Drive did not say where to send the file");
      at = 0;
      keep.at(address);
    }
    int failed = 0;
    try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
      byte[] b = new byte[65536];
      while (true) {
        check();
        done = at;
        long n = Math.min(PIECE, all - at);
        HttpURLConnection c = null;
        try {
          c = open(address, "PUT", token);
          c.setDoOutput(true); c.setFixedLengthStreamingMode(n);
          c.setRequestProperty("Content-Range", all == 0 ? "bytes */0" : "bytes " + at + "-" + (at + n - 1) + "/" + all);
          in.seek(at);
          try (OutputStream o = c.getOutputStream()) {
            for (long left = n; left > 0;) { check(); int k = in.read(b, 0, (int) Math.min(b.length, left)); if (k < 0) throw new IOException("The file changed while it was sent"); o.write(b, 0, k); left -= k; done += k; }
          }
          int status = c.getResponseCode();
          if (status == 200 || status == 201) return verified(text(c), file);
          if (status == 308) { at = range(c); failed = 0; text(c); continue; }
          String body = text(c);
          if (status < 500 && status != 408 && status != 429) throw new Refused(status, body);
          throw new IOException("Google Drive is busy");
        } catch (Refused e) { throw e; } catch (InterruptedIOException e) { if (stopped || ++failed > 4) throw e; } catch (IOException e) { if (++failed > 4) throw e; }
        finally { if (c != null) c.disconnect(); }
        for (int i = 0; i < 10 * failed * failed; i++) { check(); try { Thread.sleep(100); } catch (InterruptedException e) { throw new InterruptedIOException("Stopped"); } }
        try { at = reached(address, token); } catch (Refused e) { throw e; } catch (IOException e) { continue; }
        if (at < 0) return verified(finished, file);
      }
    }
  }
  private String finished = "";
  private static long range(HttpURLConnection c) { String r = c.getHeaderField("Range"); return r == null ? 0 : Long.parseLong(r.substring(r.lastIndexOf('-') + 1).trim()) + 1; }
  /** How much of an upload arrived, or -1 when it is complete. */
  private long reached(String address, String token) throws IOException {
    HttpURLConnection c = open(address, "PUT", token);
    try {
      c.setDoOutput(true); c.setFixedLengthStreamingMode(0); c.setRequestProperty("Content-Range", "bytes */" + all);
      c.getOutputStream().close();
      int status = c.getResponseCode();
      if (status == 308) return range(c);
      finished = fine(c);
      return -1;
    } finally { c.disconnect(); }
  }
  private static String verified(String answer, File file) throws IOException {
    String theirs = find(answer, "md5Checksum");
    if (!theirs.isEmpty() && !theirs.equalsIgnoreCase(sum(file))) throw new IOException("The copy on Google Drive is not the same. It will be sent again.");
    return answer;
  }

  /** Brings a file. It gets its real name only when all of it is here and right. */
  void get(String token, String id, File target, String md5) throws IOException {
    File part = new File(target.getPath() + ".part");
    HttpURLConnection c = open(host + "/drive/v3/files/" + id + "?alt=media", "GET", token);
    try {
      if (c.getResponseCode() != 200) fine(c);
      all = c.getContentLengthLong(); done = 0;
      byte[] b = new byte[65536];
      try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) { for (int n; (n = in.read(b)) > 0;) { check(); out.write(b, 0, n); done += n; } out.getFD().sync(); }
      if (md5 != null && !md5.isEmpty() && !md5.equalsIgnoreCase(sum(part))) throw new IOException("The file did not arrive complete");
      if (!part.renameTo(target)) throw new IOException("The file could not be saved");
    } finally { c.disconnect(); if (part.exists()) part.delete(); }
  }

  /** The picture of the account, 240 points wide. False when it has none. It is open to everybody who knows its address, so no key is sent. */
  boolean face(String token, File target) throws IOException {
    String address = find(call(token, "GET", WHO, ""), "photoLink").replace("\\u003d", "=");
    if (address.isEmpty()) return false;
    URL url = new URL(address.replaceAll("=s\\d+(-[a-z0-9-]+)?$", "=s240-c"));
    if (!url.getProtocol().equals("https") || !url.getHost().endsWith(".googleusercontent.com")) if (!address.startsWith(host + "/")) throw new IOException("Not a picture from Google");
    File part = new File(target.getPath() + ".part");
    HttpURLConnection c = (HttpURLConnection) url.openConnection();
    c.setConnectTimeout(15000); c.setReadTimeout(20000); c.setInstanceFollowRedirects(false);
    try {
      if (c.getResponseCode() != 200) return false;
      long all = 0;
      byte[] b = new byte[16384];
      try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) { for (int n; (n = in.read(b)) > 0;) { check(); all += n; if (all > 3000000) return false; out.write(b, 0, n); } }
      return all > 0 && part.renameTo(target);
    } finally { c.disconnect(); if (part.exists()) part.delete(); }
  }

  static String sum(File file) throws IOException {
    try (FileInputStream in = new FileInputStream(file)) {
      MessageDigest d = MessageDigest.getInstance("MD5");
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0;) d.update(b, 0, n);
      StringBuilder s = new StringBuilder();
      for (byte x : d.digest()) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
      return s.toString();
    } catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e); }
  }
}
