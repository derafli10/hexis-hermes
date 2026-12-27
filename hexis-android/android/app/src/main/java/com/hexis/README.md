# Hexis Native Modules

This directory contains Kotlin native modules for the Hexis Android application.

## Modules

### TimerStateModule

**Purpose**: Provides SharedPreferences mirror of MMKV timer state to enable boot restoration.

**Why it exists**: The BootCompletedReceiver runs in a restricted context and cannot access MMKV storage directly. SharedPreferences is accessible from boot receivers, making it the ideal redundant persistence layer for timer restoration after device reboot.

**Files**:
- `TimerStateModule.kt` - Native module implementation
- `TimerStatePackage.kt` - React Native package registration
- `MainApplication.kt` - Package registration in app

**API**:

```kotlin
// JavaScript/TypeScript usage:
import { NativeModules } from 'react-native';
const { TimerStateModule } = NativeModules;

// Save state
await TimerStateModule.saveTimerState(sessionId, jsonState);

// Load state
const state = await TimerStateModule.loadTimerState();

// Clear state
await TimerStateModule.clearTimerState();
```

**Data Format**:

SharedPreferences stores the following keys:
- `session_id` (String)
- `block_id` (String)
- `task_title` (String)
- `state` (String): PLANNED | RUNNING_FOCUS | RUNNING_BREAK | IDLE | INTERRUPTED
- `focus_duration_ms` (Long)
- `break_duration_ms` (Long)
- `start_time_ms` (Long)
- `focus_end_time_ms` (Long)
- `break_end_time_ms` (Long)
- `logical_day` (String): YYYY-MM-DD
- `slot_index` (Int): 0-47

**Requirements**: FR-5 (Timer Hardening), NFR-Reliability

**Design Reference**: Native Integration §11.2 (SharedPreferences Mirror)

## Development

### Building

```bash
cd android
./gradlew assembleDebug
```

### Testing

TypeScript unit tests are in `src/services/NativeTimerState.test.ts`.

Run tests:
```bash
npm test -- NativeTimerState.test.ts
```

### Adding a New Module

1. Create `YourModule.kt` implementing `ReactContextBaseJavaModule`
2. Create `YourPackage.kt` implementing `ReactPackage`
3. Register in `MainApplication.kt` by adding to packageList
4. Create TypeScript wrapper in `src/services/YourModule.ts`
5. Add unit tests in `src/services/YourModule.test.ts`

### Code Style

- Use KDoc comments for public methods
- Include requirement and design references in class-level comments
- Handle all errors with descriptive messages
- Use companion objects for constants
- Prefer `by lazy` for expensive initialization

### Error Handling

All module methods should:
1. Wrap operations in try-catch blocks
2. Reject promises with descriptive error codes
3. Include original error message in rejection
4. Pass exception as third parameter to promise.reject()

Example:
```kotlin
@ReactMethod
fun someMethod(promise: Promise) {
    try {
        // ... operation
        promise.resolve(result)
    } catch (e: Exception) {
        promise.reject("OPERATION_ERROR", "Failed to do something: ${e.message}", e)
    }
}
```

## Troubleshooting

### Module not found in NativeModules

1. Verify package is registered in `MainApplication.kt`
2. Rebuild native code: `./gradlew clean assembleDebug`
3. Clear Metro cache: `npx expo start -c`
4. Reinstall app on device

### SharedPreferences not persisting

1. Check MODE_PRIVATE is used (not MODE_WORLD_READABLE)
2. Verify apply() is called on editor
3. Check device storage permissions
4. Verify SharedPreferences name matches between save/load

### BootReceiver not reading state

1. Confirm RECEIVE_BOOT_COMPLETED permission in AndroidManifest.xml
2. Verify receiver is registered with correct intent filter
3. Check SharedPreferences name matches TimerStateModule
4. Test with `adb shell am broadcast -a android.intent.action.BOOT_COMPLETED`

## References

- [React Native Native Modules (Android)](https://reactnative.dev/docs/native-modules-android)
- [SharedPreferences Documentation](https://developer.android.com/reference/android/content/SharedPreferences)
- [BroadcastReceiver Documentation](https://developer.android.com/reference/android/content/BroadcastReceiver)
