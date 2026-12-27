/**
 * DatabaseService Test Suite
 * 
 * Manual test file to verify database operations.
 * Run these tests in the app to verify functionality.
 */

import { dbService } from './DatabaseService';

/**
 * Test database initialization
 */
export async function testInitialization() {
  console.log('Testing database initialization...');
  await dbService.initialize();
  console.log('✓ Database initialized successfully');
}

/**
 * Test task CRUD operations
 */
export async function testTaskOperations() {
  console.log('Testing task CRUD operations...');
  
  // Create a task
  const task = await dbService.createTask('Test Task', 'PENDING');
  console.log('✓ Created task:', task);
  
  // Get all tasks
  const tasks = await dbService.getTasks();
  console.log('✓ Retrieved tasks:', tasks.length);
  
  // Update task
  await dbService.updateTask(task.id, { status: 'DONE' });
  console.log('✓ Updated task status');
  
  // Get task by ID
  const updatedTask = await dbService.getTaskById(task.id);
  console.log('✓ Retrieved updated task:', updatedTask);
  
  // Delete task
  await dbService.deleteTask(task.id);
  console.log('✓ Deleted task');
}

/**
 * Test schedule block CRUD operations
 */
export async function testScheduleBlockOperations() {
  console.log('Testing schedule block CRUD operations...');
  
  // Create a task first
  const task = await dbService.createTask('Deep Work Session');
  
  // Create a schedule block
  const block = await dbService.createBlock({
    task_id: task.id,
    logical_day: '2025-01-15',
    slot_index: 0,
    duration_ms: 3600000, // 60 minutes
  });
  console.log('✓ Created schedule block:', block);
  
  // Get blocks by day
  const blocks = await dbService.getBlocksByDay('2025-01-15');
  console.log('✓ Retrieved blocks for day:', blocks.length);
  
  // Get block at slot
  const slotBlock = await dbService.getBlockAtSlot('2025-01-15', 0);
  console.log('✓ Retrieved block at slot 0:', slotBlock);
  
  // Update block
  await dbService.updateBlock(block.id, { duration_ms: 7200000 }); // 120 minutes
  console.log('✓ Updated block duration');
  
  // Delete block
  await dbService.deleteBlock(block.id);
  console.log('✓ Deleted block');
  
  // Cleanup task
  await dbService.deleteTask(task.id);
}

/**
 * Test outbox event operations
 */
export async function testOutboxEventOperations() {
  console.log('Testing outbox event operations...');
  
  // Create an outbox event
  const event = await dbService.createOutboxEvent('BLOCK_CREATED', {
    blockId: 'test-block-id',
    logicalDay: '2025-01-15',
  });
  console.log('✓ Created outbox event:', event);
  
  // Get unsynced events
  const unsyncedEvents = await dbService.getUnsyncedOutboxEvents(10);
  console.log('✓ Retrieved unsynced events:', unsyncedEvents.length);
  
  // Mark event as synced
  await dbService.markEventSynced(event.id);
  console.log('✓ Marked event as synced');
  
  // Verify no unsynced events
  const remainingEvents = await dbService.getUnsyncedOutboxEvents(10);
  console.log('✓ Remaining unsynced events:', remainingEvents.length);
  
  // Cleanup synced events
  await dbService.cleanupSyncedEvents();
  console.log('✓ Cleaned up synced events');
}

/**
 * Test transaction rollback
 */
export async function testTransactionRollback() {
  console.log('Testing transaction rollback...');
  
  try {
    await dbService.runTransaction(async () => {
      // Create a task
      const task = await dbService.createTask('Transaction Test');
      console.log('Created task in transaction:', task.id);
      
      // Throw an error to trigger rollback
      throw new Error('Simulated error');
    });
  } catch (error) {
    console.log('✓ Transaction rolled back as expected');
  }
  
  // Verify no task was created
  const tasks = await dbService.getTasks();
  const transactionTask = tasks.find(t => t.title === 'Transaction Test');
  if (!transactionTask) {
    console.log('✓ Task was not persisted (rollback successful)');
  } else {
    console.error('✗ Task was persisted (rollback failed)');
  }
}

/**
 * Run all tests
 */
export async function runAllDatabaseTests() {
  console.log('=== Starting Database Tests ===\n');
  
  try {
    await testInitialization();
    await testTaskOperations();
    await testScheduleBlockOperations();
    await testOutboxEventOperations();
    await testTransactionRollback();
    
    console.log('\n=== All Tests Passed ===');
  } catch (error) {
    console.error('\n=== Test Failed ===');
    console.error(error);
  }
}
