'use strict';

// Installed before Code-OSS creates any windows, including later auxiliary windows.
// Window icons and taskbar relaunch metadata are separate from the starter's icon.
function installWindowsBranding(app, { iconPath, launcherPath, appId, displayName }) {
  app.on('browser-window-created', (_event, window) => {
    try {
      window.setIcon(iconPath);
      window.setAppDetails({
        appId,
        appIconPath: iconPath,
        appIconIndex: 0,
        relaunchCommand: `"${launcherPath}"`,
        relaunchDisplayName: displayName
      });
    } catch (error) {
      // A missing branding asset must never prevent editing or saving a project.
      console.warn('pidRoboStudio: Windows icon could not be applied:', error);
    }
  });
}

module.exports = { installWindowsBranding };
