import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { api, getErrorMessage, hasApiUrl } from './api';
import { useSession } from './session';
import type { RootStackParamList } from './routes';
import type { User } from './types';
import { Button, Card, ChoiceRow, Field, Loading, Notice, Page, uiStyles } from './ui';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

export function SignInScreen() {
  const { setAuthenticated, error: sessionError } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function login() {
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.get('/health');
      const response = await api.post('/auth/login', { username: username.trim(), password });
      const data = response.data as { token?: string; user?: User; message?: string };
      if (!data.token || !data.user) throw new Error('The server response did not contain a login session.');
      if (data.user.role !== 'staff') {
        throw new Error('Admin accounts should use the website. Sign in with an authorized staff account.');
      }
      await setAuthenticated(data.token, data.user);
    } catch (reason) {
      setError(getErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <Card style={{
        width: '90%', maxWidth: 400, alignSelf: 'center', marginTop: 48, padding: 28,
        backgroundColor: 'rgba(255,255,255,0.16)', borderColor: 'rgba(255,255,255,0.3)',
        borderRadius: 20, shadowOpacity: 0.22, shadowRadius: 20, shadowOffset: { width: 0, height: 8 },
      }}>
        <Field label="" placeholder="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoComplete="username" returnKeyType="next" />
        <Field label="" placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={login} />
        {!hasApiUrl() && <Notice tone="error">Configure EXPO_PUBLIC_API_URL with your reachable existing API address before signing in.</Notice>}
        <Notice tone="error">{sessionError}</Notice>
        <Notice tone="error">{error}</Notice>
        <Button title={busy ? 'Signing in…' : 'Login'} onPress={login} disabled={busy || !hasApiUrl()} />
        {busy && <Loading label="Connecting to the attendance server" />}
      </Card>
    </Page>
  );
}

export function ClassSelectScreen() {
  const { user, setAuthenticated, clearSession } = useSession();
  const [classId, setClassId] = useState(user?.program === 'PG' ? 'PGCS1' : 'CS1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choices = user?.program === 'PG' ? ['PGCS1', 'PGCS2'] :
    user?.program === 'All' ? ['CS1', 'CS2', 'CS3', 'PGCS1', 'PGCS2'] : ['CS1', 'CS2', 'CS3'];

  async function selectClass() {
    setBusy(true);
    setError('');
    try {
      const response = await api.post('/auth/select-class', { classId });
      const data = response.data as { token?: string; user?: User };
      if (!data.token || !data.user) throw new Error('The server did not return the selected class session.');
      await setAuthenticated(data.token, data.user);
    } catch (reason) {
      setError(getErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await clearSession();
    } catch (reason) {
      Alert.alert('Logout', getErrorMessage(reason));
    }
  }

  return (
    <Page title="Select Your Class">
      <Card>
        <Text style={uiStyles.body}>Logged in as {user?.name}</Text>
        <ChoiceRow label="Class" options={choices} value={classId} onChange={setClassId} />
        <Notice tone="error">{error}</Notice>
        <Button title={busy ? 'Selecting…' : 'Continue'} onPress={selectClass} disabled={busy} />
        <Button title="Logout" tone="red" onPress={logout} />
      </Card>
    </Page>
  );
}

export function DashboardScreen() {
  const navigation = useNavigation<Navigation>();
  const { user, clearSession, error: sessionError } = useSession();
  const [busy, setBusy] = useState(false);
  if (!user) return <Loading />;

  async function logout() {
    setBusy(true);
    try {
      await clearSession();
    } catch (reason) {
      Alert.alert('Logout', getErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  const academicYear = user.year === '1' ? '1st Year' : user.year === '2' ? '2nd Year' : user.year === '3' ? '3rd Year' : `${user.year}th Year`;
  const classId = user.classId || `${user.program === 'PG' ? 'PGCS' : 'CS'}${user.year}`;
  const isStaff = user.role === 'staff';

  return (
    <Page>
      <Card>
        <Text style={uiStyles.heading}>{isStaff
          ? `Welcome, ${user.department} - ${user.program} ${academicYear} (${classId})`
          : 'Staff account required'}</Text>
        <Notice tone="error">{sessionError}</Notice>
        {!isStaff && <Notice tone="error">Use the website for administration and sign in here with a staff account to mark attendance.</Notice>}
        <View style={{ marginTop: 16 }}>
          {isStaff && <Button title="Attendance" onPress={() => navigation.navigate('Attendance', { mode: 'period' })} />}
          <Button title={busy ? 'Logging out…' : 'Logout'} tone="red" onPress={logout} disabled={busy} />
        </View>
      </Card>
    </Page>
  );
}
