# Meow Simulator v6
> Release Date: 02-01-2027

- Fixed profile loading so a broken profile no longer prevents other profiles from working.
- Profiles with missing keyboxes or invalid values are now skipped instead of causing the entire configuration to fail.
- Fixed an issue where previously working profiles could stop working after a reboot because of another profile's invalid configuration.
- Improved error handling when loading profile configurations.
- Fixed the dashboard showing **Healthy** even when no keybox was present.
- Added proper checks for missing keyboxes and invalid profile configurations.
- Improved health status reporting so configuration issues are easier to identify.
- Error messages now point to the affected profile and the problem, rather than simply reporting a healthy status.
- Fixed StrongBox KeyMint version reporting to prevent it from exceeding the version declared by the device.
- Ported JingMatrix's StrongBox version fix from TEESimulator.
- StrongBox changes still need testing on a device with actual StrongBox hardware.


#


# Meow Simulator v5
> Release Date: 27-12-2026

### Fixed
- Fixed Device Props attestation failures when using profile details from another device.
- [HOT-INSTALL] Resolved a conflict with the TrickyStore bundled with Integrity Box. It is now automatically stopped during installation.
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
