import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from '../services/auth';
import { cacheContacts } from '../services/sos';
import {
  addEmergencyContact,
  deleteEmergencyContact,
  getEmergencyContacts,
  type EmergencyContactItem,
  getUserProfile,
  type UserProfile,
  updateEmergencyContact,
} from '../services/api';
import BottomNavigation from '../components/common/BottomNavigation';

export default function ProfileScreen() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [contacts, setContacts] = useState<EmergencyContactItem[]>([]);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [contactFormOpen, setContactFormOpen] = useState(false);
  const [editingContact, setEditingContact] =
    useState<EmergencyContactItem | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactRelationship, setContactRelationship] = useState('');
  const [contactFormError, setContactFormError] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [deletingContactId, setDeletingContactId] = useState<string | null>(null);
  const [confirmDeleteContactId, setConfirmDeleteContactId] = useState<
    string | null
  >(null);

  // Keep an on-device copy so SOS can still text your contacts when the network is down
  useEffect(() => {
    void cacheContacts(
      contacts.filter((c) => c.enabled).map((c) => ({ name: c.name, phone: c.phone || c.phoneNumber || '' })),
    );
  }, [contacts]);

  useEffect(() => {
    let active = true;
    let requestId = 0;

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const currentRequestId = ++requestId;
      setCurrentUser(user);
      setProfile(null);
      setProfileError(null);
      setContactsError(null);

      if (!user) {
        setLoadingProfile(false);
        setLoadingContacts(false);
        setProfile(null);
        setContacts([]);
        return;
      }

      setLoadingProfile(true);
      setLoadingContacts(true);

      const loadAccountData = async () => {
        try {
          const token = await user.getIdToken();
          const [profileResult, contactsResult] = await Promise.allSettled([
            getUserProfile(token),
            getEmergencyContacts(token),
          ]);

          if (!active || currentRequestId !== requestId) {
            return;
          }

          if (profileResult.status === 'fulfilled') {
            setProfile(profileResult.value.user);
          } else {
            setProfileError(
              profileResult.reason instanceof Error
                ? profileResult.reason.message
                : 'Unable to load your profile from the SafeRoute API.',
            );
          }

          if (contactsResult.status === 'fulfilled') {
            setContacts(contactsResult.value.contacts);
          } else {
            setContactsError(
              contactsResult.reason instanceof Error
                ? contactsResult.reason.message
                : 'Unable to load emergency contacts from the SafeRoute API.',
            );
          }
        } catch (error) {
          if (!active || currentRequestId !== requestId) {
            return;
          }

          const message =
            error instanceof Error
              ? error.message
              : 'Unable to retrieve your Firebase ID token.';
          setProfileError(message);
          setContactsError(message);
        } finally {
          if (active && currentRequestId === requestId) {
            setLoadingProfile(false);
            setLoadingContacts(false);
          }
        }
      };

      void loadAccountData();
    });

    return () => {
      active = false;
      requestId += 1;
      unsubscribe();
    };
  }, []);

  const resetContactForm = () => {
    setContactFormOpen(false);
    setEditingContact(null);
    setContactName('');
    setContactPhone('');
    setContactRelationship('');
    setContactFormError(null);
  };

  const handleEditContact = (contact: EmergencyContactItem) => {
    setEditingContact(contact);
    setContactName(contact.name);
    setContactPhone(contact.phone || contact.phoneNumber || '');
    setContactRelationship(contact.relationship || '');
    setContactFormError(null);
    setContactFormOpen(true);
  };

  const handleSaveContact = async () => {
    const name = contactName.trim();
    const phone = contactPhone.trim();
    const relationship = contactRelationship.trim();

    if (!name || !phone) {
      setContactFormError('Enter both a contact name and phone number.');
      return;
    }

    if (!currentUser) {
      setContactFormError('Sign in before managing emergency contacts.');
      return;
    }

    setSavingContact(true);
    setContactFormError(null);
    setContactsError(null);

    try {
      const token = await currentUser.getIdToken();
      const contactInput = {
        name,
        phone,
        relationship: relationship || 'Other',
      };

      if (editingContact) {
        const result = await updateEmergencyContact(
          token,
          editingContact.id,
          contactInput,
        );
        setContacts((previous) =>
          previous.map((contact) =>
            contact.id === editingContact.id ? result.contact : contact,
          ),
        );
      } else {
        const result = await addEmergencyContact(token, contactInput);
        setContacts((previous) => [result.contact, ...previous]);
      }

      resetContactForm();
    } catch (error) {
      setContactFormError(
        error instanceof Error
          ? error.message
          : 'Unable to save the emergency contact.',
      );
    } finally {
      setSavingContact(false);
    }
  };

  const handleDeleteContact = async (contact: EmergencyContactItem) => {
    if (!currentUser) {
      setContactsError('Sign in before managing emergency contacts.');
      return;
    }

    setDeletingContactId(contact.id);
    setContactsError(null);

    try {
      const token = await currentUser.getIdToken();
      await deleteEmergencyContact(token, contact.id);
      setContacts((previous) =>
        previous.filter((item) => item.id !== contact.id),
      );
      setConfirmDeleteContactId(null);
      if (editingContact?.id === contact.id) {
        resetContactForm();
      }
    } catch (error) {
      setContactsError(
        error instanceof Error
          ? error.message
          : 'Unable to delete the emergency contact.',
      );
    } finally {
      setDeletingContactId(null);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      Alert.alert('Signed out', 'You have been signed out successfully.');
    } catch (error) {
      Alert.alert(
        'Sign out error',
        error instanceof Error ? error.message : 'Unable to sign out.',
      );
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>USER ACCOUNT</Text>
        <Text style={styles.heading}>Profile & Settings</Text>
        <Text style={styles.subtitle}>
          Manage your personal safety profile and preferences.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Account Details</Text>
          {currentUser ? (
            <View style={styles.userInfo}>
              <Text style={styles.userName}>
                {profile?.displayName ||
                  profile?.name ||
                  currentUser.displayName ||
                  'SafeRoute User'}
              </Text>
              <Text style={styles.userEmail}>
                {profile?.email || currentUser.email}
              </Text>
              {(profile?.phoneNumber || profile?.phone || currentUser.phoneNumber) && (
                <Text style={styles.cardDescription}>
                  {profile?.phoneNumber || profile?.phone || currentUser.phoneNumber}
                </Text>
              )}
              {loadingProfile ? (
                <Text style={styles.cardMeta}>Loading profile from SafeRoute API...</Text>
              ) : profileError ? (
                <Text style={styles.errorText}>
                  Profile could not be retrieved: {profileError}
                </Text>
              ) : (
                <Text style={styles.userStatus}>Profile synced with backend</Text>
              )}
              {profile?.role === 'admin' || profile?.role === 'responder' ? (
                <Pressable
                  style={[styles.signOutButton, { backgroundColor: '#087F6B', marginBottom: 10 }]}
                  onPress={() => router.push('/review' as never)}
                >
                  <Text style={[styles.signOutButtonText, { color: '#FFFFFF' }]}>Review incident reports</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={styles.signOutButton}
                onPress={handleSignOut}
              >
                <Text style={styles.signOutButtonText}>Sign out</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.notSignedIn}>
              <Text style={styles.notSignedInText}>
                You are not currently signed in.
              </Text>
              <Pressable
                style={styles.signInButton}
                onPress={() => router.push('/login')}
              >
                <Text style={styles.signInButtonText}>Sign in / Register</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.contactsHeader}>
            <Text style={styles.cardTitle}>Emergency Contacts</Text>
            {currentUser ? (
              <Pressable
                accessibilityRole="button"
                style={styles.addContactButton}
                onPress={() => {
                  if (contactFormOpen && !editingContact) {
                    resetContactForm();
                  } else {
                    setEditingContact(null);
                    setContactName('');
                    setContactPhone('');
                    setContactRelationship('');
                    setContactFormError(null);
                    setContactFormOpen(true);
                  }
                }}
              >
                <Text style={styles.addContactButtonText}>
                  {contactFormOpen && !editingContact ? 'Cancel' : '+ Add'}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.cardDescription}>
            Configure trusted contacts who will receive emergency notifications
            and journey-sharing updates.
          </Text>
          {contactFormOpen ? (
            <View style={styles.contactForm}>
              <Text style={styles.contactFormTitle}>
                {editingContact ? 'Edit contact' : 'Add emergency contact'}
              </Text>
              <TextInput
                accessibilityLabel="Contact name"
                style={styles.contactInput}
                placeholder="Full name"
                placeholderTextColor="#82918A"
                value={contactName}
                onChangeText={setContactName}
                autoCapitalize="words"
                editable={!savingContact}
              />
              <TextInput
                accessibilityLabel="Contact phone"
                style={styles.contactInput}
                placeholder="Phone number"
                placeholderTextColor="#82918A"
                value={contactPhone}
                onChangeText={setContactPhone}
                keyboardType="phone-pad"
                editable={!savingContact}
              />
              <TextInput
                accessibilityLabel="Contact relationship"
                style={styles.contactInput}
                placeholder="Relationship (optional)"
                placeholderTextColor="#82918A"
                value={contactRelationship}
                onChangeText={setContactRelationship}
                autoCapitalize="words"
                editable={!savingContact}
              />
              {contactFormError ? (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {contactFormError}
                </Text>
              ) : null}
              <View style={styles.formActions}>
                <Pressable
                  style={[
                    styles.saveContactButton,
                    savingContact && styles.disabledButton,
                  ]}
                  onPress={handleSaveContact}
                  disabled={savingContact}
                >
                  <Text style={styles.saveContactButtonText}>
                    {savingContact
                      ? 'Saving...'
                      : editingContact
                        ? 'Save changes'
                        : 'Save contact'}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.cancelContactButton}
                  onPress={resetContactForm}
                  disabled={savingContact}
                >
                  <Text style={styles.cancelContactButtonText}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {loadingContacts ? (
            <Text style={styles.cardMeta}>Loading contacts from SafeRoute API...</Text>
          ) : contactsError ? (
            <Text style={styles.errorText}>
              Contacts could not be retrieved: {contactsError}
            </Text>
          ) : contacts.length > 0 ? (
            <View style={styles.contactsList}>
              {contacts.map((c) => (
                <View key={c.id} style={styles.contactItem}>
                  <View style={styles.contactDetails}>
                    <Text style={styles.contactName}>{c.name}</Text>
                    <Text style={styles.contactPhone}>{c.phone || c.phoneNumber}</Text>
                    <Text style={styles.contactRelationship}>
                      {c.relationship || 'Other'}
                    </Text>
                  </View>
                  <View style={styles.contactActions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => handleEditContact(c)}
                    >
                      <Text style={styles.editContactText}>Edit</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setConfirmDeleteContactId(
                          confirmDeleteContactId === c.id ? null : c.id,
                        )
                      }
                      disabled={deletingContactId === c.id}
                    >
                      <Text style={styles.deleteContactText}>
                        {deletingContactId === c.id ? 'Deleting...' : 'Delete'}
                      </Text>
                    </Pressable>
                  </View>
                  {confirmDeleteContactId === c.id ? (
                    <View style={styles.deleteConfirmation}>
                      <Text style={styles.deleteConfirmationText}>
                        Delete {c.name}?
                      </Text>
                      <Pressable
                        style={styles.confirmDeleteButton}
                        onPress={() => void handleDeleteContact(c)}
                        disabled={deletingContactId === c.id}
                      >
                        <Text style={styles.confirmDeleteButtonText}>
                          Confirm delete
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setConfirmDeleteContactId(null)}
                        disabled={deletingContactId === c.id}
                      >
                        <Text style={styles.cancelContactButtonText}>
                          Cancel
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.cardMeta}>
              {currentUser
                ? 'No trusted contacts saved yet.'
                : 'Sign in to view and manage your emergency contacts.'}
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Preferences & Permissions</Text>
          <Text style={styles.cardDescription}>
            Location: Foreground access permitted when requested.
          </Text>
          <Text style={styles.cardDescription}>
            Notifications: Push notifications configured via Firebase.
          </Text>
        </View>
      </ScrollView>

      <BottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F5F8F7',
  },
  container: {
    padding: 20,
    paddingBottom: 28,
  },
  eyebrow: {
    color: '#087F6B',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginTop: 10,
  },
  heading: {
    color: '#183D34',
    fontSize: 30,
    fontWeight: '900',
    marginTop: 9,
  },
  subtitle: {
    color: '#70817B',
    fontSize: 13,
    lineHeight: 20,
    marginTop: 9,
    marginBottom: 22,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 17,
    marginBottom: 13,
    borderWidth: 1,
    borderColor: '#E0E9E5',
  },
  cardTitle: {
    color: '#183D34',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 8,
  },
  contactsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addContactButton: {
    backgroundColor: '#E0EFEA',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addContactButtonText: {
    color: '#087F6B',
    fontSize: 12,
    fontWeight: '800',
  },
  cardDescription: {
    color: '#70817B',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  cardMeta: {
    color: '#8A9690',
    fontSize: 11,
    marginTop: 10,
  },
  errorText: {
    color: '#C83E42',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  userInfo: {
    gap: 6,
    marginTop: 4,
  },
  userName: {
    color: '#183D34',
    fontSize: 18,
    fontWeight: '800',
  },
  userEmail: {
    color: '#087F6B',
    fontSize: 14,
    fontWeight: '600',
  },
  userStatus: {
    color: '#16865D',
    fontSize: 12,
    marginTop: 4,
  },
  signOutButton: {
    marginTop: 14,
    backgroundColor: '#FFF0EF',
    borderWidth: 1,
    borderColor: '#F0D9D7',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
  signOutButtonText: {
    color: '#C83E42',
    fontSize: 13,
    fontWeight: '800',
  },
  notSignedIn: {
    gap: 12,
    marginTop: 4,
  },
  notSignedInText: {
    color: '#70817B',
    fontSize: 13,
  },
  signInButton: {
    backgroundColor: '#087F6B',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
  signInButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  contactsList: {
    marginTop: 12,
    gap: 8,
  },
  contactForm: {
    backgroundColor: '#F8FAF9',
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#E8EFEA',
  },
  contactFormTitle: {
    color: '#183D34',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 10,
  },
  contactInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E9E5',
    borderRadius: 9,
    padding: 12,
    marginBottom: 9,
    color: '#183D34',
    fontSize: 13,
  },
  formActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  saveContactButton: {
    backgroundColor: '#087F6B',
    borderRadius: 9,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  saveContactButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  cancelContactButton: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  cancelContactButtonText: {
    color: '#70817B',
    fontSize: 12,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.6,
  },
  contactItem: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAF9',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E8EFEA',
  },
  contactDetails: {
    flex: 1,
    minWidth: 130,
  },
  contactActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  editContactText: {
    color: '#087F6B',
    fontSize: 12,
    fontWeight: '800',
  },
  deleteContactText: {
    color: '#C83E42',
    fontSize: 12,
    fontWeight: '800',
  },
  contactName: {
    color: '#183D34',
    fontSize: 14,
    fontWeight: '700',
  },
  contactPhone: {
    color: '#70817B',
    fontSize: 12,
    marginTop: 2,
  },
  contactRelationship: {
    color: '#70817B',
    fontSize: 11,
    marginTop: 3,
  },
  deleteConfirmation: {
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: '#E8EFEA',
    marginTop: 4,
    paddingTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  deleteConfirmationText: {
    color: '#4A2929',
    fontSize: 12,
    flex: 1,
  },
  confirmDeleteButton: {
    backgroundColor: '#C83E42',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  confirmDeleteButtonText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
});
