import type { CapacitorConfig } from '@capacitor/cli';

// Wraps the web build (dist/) as a native Android app. See README "Android".
const config: CapacitorConfig = {
  appId: 'io.github.theaob.gamedevstudio',
  appName: 'Game Dev Studio',
  webDir: 'dist',
  backgroundColor: '#efe4cf',
  android: {
    // The game handles its own touch gestures; no pinch-zoom in the WebView.
    allowMixedContent: false,
  },
  plugins: {
    // Edge-to-edge (Android 15+): the web page draws under the status and navigation bars
    // and pads itself with the injected --safe-area-inset-* values (see style.css).
    // index.html's viewport has viewport-fit=cover; saying so here avoids a layout jump.
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
