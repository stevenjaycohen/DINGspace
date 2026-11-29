// SPDX-License-Identifier: GPL-3.0-only
// Shared by the Shell and GTK processes in the same extension package.
// The launch argument checks compatibility before GTK creates desktop windows;
// exit status 78 tells Shell to report a mismatch instead of restarting it.
export const BACKEND_INTERFACE_VERSION = 2;
export const BACKEND_INCOMPATIBLE_EXIT_STATUS = 78;
export const BACKEND_APPLICATION_ID = 'com.stevenjaycohen.deskspace';
