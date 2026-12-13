import React from 'react';
import { ActivityIndicator, StatusBar, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from './src/session';
import { RootStackParamList } from './src/routes';
import { AttendanceScreen } from './src/WorkflowScreens';
import { ClassSelectScreen, DashboardScreen, SignInScreen } from './src/AuthScreens';
import { palette } from './src/ui';

const Stack = createNativeStackNavigator<RootStackParamList>();

function Navigation() {
  const { user, loading } = useSession();
  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.purple, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={palette.white} size="large" />
      </View>
    );
  }

  const isStaff = user?.role === 'staff';
  const classRequired = isStaff && (!user.classId || user.year === 'All');
  return (
    <NavigationContainer>
      <Stack.Navigator
        key={user ? `${user.role}:${user.classId || user.year}` : 'signed-out'}
        initialRouteName={!user ? 'SignIn' : isStaff && classRequired ? 'ClassSelect' : 'Dashboard'}
        screenOptions={{
          headerShown: false,
          animation: 'none',
          gestureEnabled: true,
          contentStyle: { backgroundColor: palette.purple },
        }}
      >
        {!user ? (
          <Stack.Screen name="SignIn" component={SignInScreen} />
        ) : isStaff && classRequired ? (
          <Stack.Screen name="ClassSelect" component={ClassSelectScreen} />
        ) : isStaff ? (
          <>
            <Stack.Screen name="Dashboard" component={DashboardScreen} />
            <Stack.Screen name="Attendance" component={AttendanceScreen} />
          </>
        ) : (
          <Stack.Screen name="Dashboard" component={DashboardScreen} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={{ flex: 1, backgroundColor: '#ffffff' }} edges={['top', 'bottom']}>
        <SessionProvider>
          <Navigation />
        </SessionProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
