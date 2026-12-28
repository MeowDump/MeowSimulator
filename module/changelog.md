# Meow Simulator v5

### Fixed
- Fixed Device Props attestation failures when using profile details from another device.
- [HOT-INSTALL] Resolved conflict with the TrickyStore bundled with Integrity Box. It is now automatically stopped during installation.
- Fixed an issue that could corrupt your configuration if the device rebooted while it was being saved.
- Fixed changes made in the Harvest section not taking effect until the next reboot.
- Fixed certain app keys being unnecessarily replaced.

### Improved & Changed
- The keybox page now displays additional information for RKP keyboxes.
- Reduced background CPU usage for better efficiency.
- Cleaned up the Harvest section by removing unnecessary labels.

### New
- Completely redesigned WebUI with smoother animations and a fresh Monet-inspired theme.
- Added support for 17 languages across the WebUI.
- Added options to reset your configuration to default or restore any of the last 5 saved versions.
- Added configuration export and import functionality.
- Added a **Save Logs** button to the System dashboard for easier issue reporting.
- Added undo support for deleted keyboxes and restored configurations.
- Added multi-app selection by long-pressing an app, allowing you to move multiple apps between profiles at once.
- Added automatic keybox revocation checks, with the results displayed on the home page.

**Special thanks to JingMatrix for TEESimulator.**
