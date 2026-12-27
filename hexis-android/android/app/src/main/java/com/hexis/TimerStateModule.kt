
package com.hexis

import android.content.Context
import android.content.SharedPreferences
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import org.json.JSONObject

class TimerStateModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val SHARED_PREFS_NAME = "timer_state"

        private const val KEY_SESSION_ID = "session_id"
        private const val KEY_BLOCK_ID = "block_id"
        private const val KEY_TASK_TITLE = "task_title"
        private const val KEY_STATE = "state"

        private const val KEY_FOCUS_DURATION_MS = "focus_duration_ms"
        private const val KEY_BREAK_DURATION_MS = "break_duration_ms"

        private const val KEY_START_TIME_MS = "start_time_ms"
        private const val KEY_FOCUS_END_TIME_MS = "focus_end_time_ms"
        private const val KEY_BREAK_START_TIME_MS = "break_start_time_ms"
        private const val KEY_BREAK_END_TIME_MS = "break_end_time_ms"
        private const val KEY_IDLE_START_TIME_MS = "idle_start_time_ms"

        private const val KEY_LOGICAL_DAY = "logical_day"
        private const val KEY_SLOT_INDEX = "slot_index"
    }

    private val sharedPreferences: SharedPreferences by lazy {
        reactApplicationContext.getSharedPreferences(
            SHARED_PREFS_NAME,
            Context.MODE_PRIVATE
        )
    }

    override fun getName(): String = "TimerStateModule"

    @ReactMethod
    fun saveTimerState(
        sessionId: String,
        state: String,
        promise: Promise
    ) {
        try {
            val jsonState = JSONObject(state)

            synchronized(sharedPreferences) {
                val saved = sharedPreferences.edit()
                    .putString(KEY_SESSION_ID, sessionId)
                    .putString(KEY_BLOCK_ID, jsonState.optString("blockId", ""))
                    .putString(KEY_TASK_TITLE, jsonState.optString("taskTitle", ""))
                    .putString(KEY_STATE, jsonState.optString("state", ""))

                    .putLong(
                        KEY_FOCUS_DURATION_MS,
                        jsonState.optLong("focusDurationMs", 0L)
                    )
                    .putLong(
                        KEY_BREAK_DURATION_MS,
                        jsonState.optLong("breakDurationMs", 0L)
                    )

                    .putLong(
                        KEY_START_TIME_MS,
                        jsonState.optLong("startTimeMs", 0L)
                    )
                    .putLong(
                        KEY_FOCUS_END_TIME_MS,
                        jsonState.optLong("focusEndTimeMs", 0L)
                    )
                    .putLong(
                        KEY_BREAK_START_TIME_MS,
                        jsonState.optLong("breakStartTimeMs", 0L)
                    )
                    .putLong(
                        KEY_BREAK_END_TIME_MS,
                        jsonState.optLong("breakEndTimeMs", 0L)
                    )
                    .putLong(
                        KEY_IDLE_START_TIME_MS,
                        jsonState.optLong("idleStartTimeMs", 0L)
                    )

                    .putString(
                        KEY_LOGICAL_DAY,
                        jsonState.optString("logicalDay", "")
                    )
                    .putInt(
                        KEY_SLOT_INDEX,
                        jsonState.optInt("slotIndex", -1)
                    )
                    .commit()

                if (!saved) {
                    promise.reject(
                        "SAVE_ERROR",
                        "Failed to persist timer state to SharedPreferences"
                    )
                    return
                }
            }

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject(
                "SAVE_ERROR",
                "Failed to save timer state: ${e.message}",
                e
            )
        }
    }

    @ReactMethod
    fun loadTimerState(promise: Promise) {
        try {
            val sessionId = sharedPreferences.getString(
                KEY_SESSION_ID,
                null
            )

            if (sessionId.isNullOrBlank()) {
                promise.resolve(null)
                return
            }

            val timerState: WritableMap = Arguments.createMap().apply {
                putString("sessionId", sessionId)

                putString(
                    "blockId",
                    sharedPreferences.getString(KEY_BLOCK_ID, "")
                )
                putString(
                    "taskTitle",
                    sharedPreferences.getString(KEY_TASK_TITLE, "")
                )
                putString(
                    "state",
                    sharedPreferences.getString(KEY_STATE, "")
                )

                putDouble(
                    "focusDurationMs",
                    sharedPreferences.getLong(
                        KEY_FOCUS_DURATION_MS,
                        0L
                    ).toDouble()
                )
                putDouble(
                    "breakDurationMs",
                    sharedPreferences.getLong(
                        KEY_BREAK_DURATION_MS,
                        0L
                    ).toDouble()
                )

                putDouble(
                    "startTimeMs",
                    sharedPreferences.getLong(
                        KEY_START_TIME_MS,
                        0L
                    ).toDouble()
                )
                putDouble(
                    "focusEndTimeMs",
                    sharedPreferences.getLong(
                        KEY_FOCUS_END_TIME_MS,
                        0L
                    ).toDouble()
                )
                putDouble(
                    "breakStartTimeMs",
                    sharedPreferences.getLong(
                        KEY_BREAK_START_TIME_MS,
                        0L
                    ).toDouble()
                )
                putDouble(
                    "breakEndTimeMs",
                    sharedPreferences.getLong(
                        KEY_BREAK_END_TIME_MS,
                        0L
                    ).toDouble()
                )
                putDouble(
                    "idleStartTimeMs",
                    sharedPreferences.getLong(
                        KEY_IDLE_START_TIME_MS,
                        0L
                    ).toDouble()
                )

                putString(
                    "logicalDay",
                    sharedPreferences.getString(KEY_LOGICAL_DAY, "")
                )
                putInt(
                    "slotIndex",
                    sharedPreferences.getInt(KEY_SLOT_INDEX, -1)
                )
            }

            promise.resolve(timerState)
        } catch (e: Exception) {
            promise.reject(
                "LOAD_ERROR",
                "Failed to load timer state: ${e.message}",
                e
            )
        }
    }

    @ReactMethod
    fun clearTimerState(promise: Promise) {
        try {
            val cleared = sharedPreferences.edit()
                .clear()
                .commit()

            promise.resolve(cleared)
        } catch (e: Exception) {
            promise.reject(
                "CLEAR_ERROR",
                "Failed to clear timer state: ${e.message}",
                e
            )
        }
    }

    @ReactMethod
    fun clearTimerStateIfSession(
        sessionId: String,
        promise: Promise
    ) {
        try {
            synchronized(sharedPreferences) {
                val currentSessionId = sharedPreferences.getString(
                    KEY_SESSION_ID,
                    null
                )

                if (currentSessionId != sessionId) {
                    promise.resolve(false)
                    return
                }

                val cleared = sharedPreferences.edit()
                    .clear()
                    .commit()

                promise.resolve(cleared)
            }
        } catch (e: Exception) {
            promise.reject(
                "CLEAR_IF_SESSION_ERROR",
                "Failed to conditionally clear native timer state: ${e.message}",
                e
            )
        }
    }
}
