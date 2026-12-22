# Building the AstraTime Native Android APK

Because this workspace runs inside a browser container without Java, Gradle, or the Android SDK, the binary `.apk` file cannot be compiled directly here. All native Android source code is already included in `android/` and connected to the web app via `src/lib/nativeBridge.ts`.

## What the Native Android App Includes
- **Exact Background Alarms**: `AlarmManager.setAlarmClock(...)` fires even when AstraTime is closed, swiped away, or the phone is locked in Doze mode.
- **Continuous 1+ Minute Ringing & Vibration**: Foreground service (`AlarmService`, `foregroundServiceType="mediaPlayback"`) loops the system alarm tone (`USAGE_ALARM`) and vibrates continuously (`VibrationAttributes.USAGE_ALARM`) for your chosen duration (minimum 1 minute).
- **Lock-Screen Full-Screen Alarm UI**: `AlarmActivity` turns the screen on over the lock screen with a live countdown and **Stop alarm** button.
- **Auto-Reschedule**: `BootReceiver` restores all scheduled alarms after phone restarts, app updates, time zone changes, or exact-alarm permission changes.
- **Full Feature Preservation**: Loads the exact AstraTime React UI offline from `android/app/src/main/assets/www/` with `localStorage`, Admin panel, Lab indicators, rooms, PIN lock, and dark mode intact.

## Option 1: Build APK Automatically on GitHub (No Android Studio Needed)
1. Push this project to a GitHub repository.
2. Open the **Actions** tab and run **Build AstraTime Android APK**.
3. Download **`AstraTime-debug-apk`** from the workflow run artifacts and install `app-debug.apk` on your Android phone.

## Option 2: Build Locally in Android Studio
1. Run:
   ```bash
   npm install
   npm run build
   rm -rf android/app/src/main/assets/www
   mkdir -p android/app/src/main/assets/www
   cp -r dist/* android/app/src/main/assets/www/
   ```
2. Open the `android/` folder in **Android Studio**.
3. Let Gradle sync, then choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. Transfer and install `android/app/build/outputs/apk/debug/app-debug.apk` on your Android phone.

## First-Launch Permissions on Android
In **AstraTime → Alerts → Native Android background alarms**, enable:
1. **Exact alarms permission** (Android 12+)
2. **Notifications permission** (Android 13+)
3. **Battery unrestricted** (recommended on Xiaomi, Samsung, OnePlus, Oppo, and Vivo devices)
