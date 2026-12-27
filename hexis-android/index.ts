import './src/polyfills';
import { registerRootComponent } from 'expo';
import { registerBackgroundNotificationHandler } from './src/services/NotificationService';
import { handleTimerNotificationEvent } from './src/services/timerNotificationActions';

import App from './App';

// Handles Cancel and Skip Break while the app is in the background or closed.
registerBackgroundNotificationHandler(handleTimerNotificationEvent);

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
