package dev.wfe;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Hand the self-contained game to Android Chrome, which can expose Dawn/Vulkan on old WebView systems. */
public final class ChromeActivity extends Activity {
    private volatile ServerSocket listener;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        new Thread(new Runnable() { public void run() { serve(); } }, "wfe-launch").start();
    }

    private void fallback() {
        if (isFinishing() || isDestroyed()) return;
        Toast.makeText(this, "Chrome unavailable. Opening WebView.", Toast.LENGTH_LONG).show();
        startActivity(new Intent(this, GameActivity.class));
        finish();
    }

    private void serve() {
        // Keep the origin stable for browser saves across launches. Never serve on a LAN interface.
        int port = 20000 + Math.floorMod(getPackageName().hashCode(), 20000);
        String path = "/" + UUID.randomUUID() + "/index.html";
        String origin = "127.0.0.1:" + port;
        try (ServerSocket server = new ServerSocket()) {
            listener = server;
            server.setReuseAddress(true);
            server.bind(new InetSocketAddress("127.0.0.1", port), 4);
            server.setSoTimeout(1000);
            runOnUiThread(new Runnable() { public void run() {
                if (isFinishing() || isDestroyed()) return;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("http://" + origin + path))
                        .setPackage("com.android.chrome"));
                } catch (ActivityNotFoundException e) { fallback(); }
            }});
            long end = SystemClock.elapsedRealtime() + 60000;
            while (!server.isClosed() && SystemClock.elapsedRealtime() < end) {
                try (Socket client = server.accept()) {
                    client.setSoTimeout(2000);
                    send(client, path, origin);
                } catch (SocketTimeoutException ignored) {
                    // Chrome may preconnect before sending its navigation request.
                } catch (IOException e) {
                    if (server.isClosed()) return;
                }
            }
            runOnUiThread(new Runnable() { public void run() { finish(); } });
        } catch (IOException e) { runOnUiThread(new Runnable() { public void run() { fallback(); } }); }
    }

    private void send(Socket client, String path, String origin) throws IOException {
        InputStream in = new BufferedInputStream(client.getInputStream());
        StringBuilder header = new StringBuilder();
        while (header.length() < 8192) {
            int ch = in.read();
            if (ch < 0) return;
            header.append((char) ch);
            int n = header.length();
            if (ch == 10 && n >= 4 && header.substring(n - 4).equals("\r\n\r\n")) break;
        }
        String request = header.toString();
        OutputStream out = client.getOutputStream();
        if (!(request.startsWith("GET " + path + " HTTP/1.1\r\n")
            || request.startsWith("GET " + path + "?backend=gl HTTP/1.1\r\n"))
            || !request.toLowerCase(java.util.Locale.ROOT).contains("\r\nhost: " + origin + "\r\n")) {
            out.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            return;
        }
        try (InputStream asset = getAssets().open("index.html")) {
            out.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n" +
                "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\n" +
                "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            byte[] buf = new byte[65536];
            for (int n; (n = asset.read(buf)) != -1;) out.write(buf, 0, n);
        }
    }

    @Override public void onRestart() { super.onRestart(); finish(); }

    @Override public void onDestroy() {
        ServerSocket server = listener;
        if (server != null) try { server.close(); } catch (IOException ignored) {}
        super.onDestroy();
    }
}
