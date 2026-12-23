// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

const { withGradleProperties } = require('expo/config-plugins');

// Leaves out parts this app never uses, so the download stays small.
module.exports = (config) =>
  withGradleProperties(config, (c) => {
    const set = (key, value) => {
      const item = c.modResults.find((i) => i.type === 'property' && i.key === key);
      if (item) item.value = value;
      else c.modResults.push({ type: 'property', key, value });
    };
    set('expo.gif.enabled', 'false');
    set('expo.webp.enabled', 'false');
    // Code shrinking can hide bugs. It stays off until the engine is proven.
    set('android.enableMinifyInReleaseBuilds', 'false');
    set('org.gradle.jvmargs', '-Xmx4096m -XX:MaxMetaspaceSize=1024m');
    return c;
  });
