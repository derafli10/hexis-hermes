package com.hexis

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** A session that native code started and JavaScript has not taken over yet. */
data class NativeSessionRecord(
    val sessionId: String,
    val block: ScheduledBlock,
    val startMs: Long,
    val focusMs: Long,
    val startSource: String
)

/**
 * Persistent data for starting focus from the schedule. Callers hold
 * [ScheduledFocusManager]'s lock while reading and changing it.
 */
class ScheduledFocusStore(context: Context) {
    private val prefs = context.getSharedPreferences("scheduled_focus", Context.MODE_PRIVATE)

    var blocks: List<ScheduledBlock>
        get() = readArray("blocks").map(::blockFromJson)
        set(value) {
            write("blocks", value.map(::blockToJson))
        }

    /** Blocks that were started, cancelled, or missed, and must not prompt again. */
    val handledKeys: Set<String>
        get() = prefs.getStringSet("handled", emptySet()).orEmpty()

    /** The block whose countdown is running. */
    var promptingKey: String?
        get() = prefs.getString("prompting", null)
        set(value) {
            prefs.edit().putString("prompting", value).commit()
        }

    val sessions: List<NativeSessionRecord>
        get() = readArray("sessions").map { json ->
            NativeSessionRecord(
                sessionId = json.getString("sessionId"),
                block = blockFromJson(json.getJSONObject("block")),
                startMs = json.getLong("startMs"),
                focusMs = json.getLong("focusMs"),
                startSource = json.getString("startSource")
            )
        }

    val sessionsJson: String
        get() = prefs.getString("sessions", null) ?: "[]"

    fun addSession(record: NativeSessionRecord): Boolean =
        write(
            "sessions",
            readArray("sessions") + JSONObject()
                .put("sessionId", record.sessionId)
                .put("block", blockToJson(record.block))
                .put("startMs", record.startMs)
                .put("focusMs", record.focusMs)
                .put("startSource", record.startSource)
        )

    fun removeSessions(ids: Set<String>) {
        write("sessions", readArray("sessions").filter { it.getString("sessionId") !in ids })
    }

    fun markHandled(keys: Collection<String>, nowMs: Long) {
        // Keys end in the start time. Old ones can never match a block again.
        val recent = handledKeys.filter {
            (it.substringAfterLast('@').toLongOrNull() ?: 0L) > nowMs - KEEP_HANDLED_MS
        }
        prefs.edit().putStringSet("handled", (recent + keys).toSet()).commit()
    }

    private fun readArray(key: String): List<JSONObject> {
        val array = JSONArray(prefs.getString(key, null) ?: "[]")
        return List(array.length()) { array.getJSONObject(it) }
    }

    private fun write(key: String, items: List<JSONObject>): Boolean =
        prefs.edit().putString(key, JSONArray(items).toString()).commit()

    companion object {
        private const val KEEP_HANDLED_MS = 2 * 24 * 60 * 60_000L

        fun blocksFromJson(json: String): List<ScheduledBlock> {
            val array = JSONArray(json)
            return List(array.length()) { blockFromJson(array.getJSONObject(it)) }
        }

        private fun blockFromJson(json: JSONObject) = ScheduledBlock(
            blockId = json.getString("blockId"),
            taskTitle = json.getString("taskTitle"),
            blockType = json.getString("blockType"),
            logicalDay = json.getString("logicalDay"),
            slotIndex = json.getInt("slotIndex"),
            startMs = json.getLong("startMs"),
            endMs = json.getLong("endMs"),
            focusMs = json.getLong("focusMs"),
            breakMs = json.getLong("breakMs")
        )

        private fun blockToJson(block: ScheduledBlock) = JSONObject()
            .put("blockId", block.blockId)
            .put("taskTitle", block.taskTitle)
            .put("blockType", block.blockType)
            .put("logicalDay", block.logicalDay)
            .put("slotIndex", block.slotIndex)
            .put("startMs", block.startMs)
            .put("endMs", block.endMs)
            .put("focusMs", block.focusMs)
            .put("breakMs", block.breakMs)
    }
}
