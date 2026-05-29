import * as Contacts from 'expo-contacts';
import { Search, UserPlus, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '../lib/colors';
import { haptics } from '../lib/haptics';
import { colors, radius, spacing } from '../lib/theme';

type ContactRow = {
  id: string;
  name: string;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Fired when a contact name is picked. The sheet auto-closes. */
  onPick: (name: string) => void;
};

/**
 * Contact picker bottom-sheet. Reads the device address book via
 * `expo-contacts`, then surfaces a searchable list of names. Picking
 * a row fires `onPick(name)` and closes the sheet — the parent
 * (create-stock screen) drops the name straight into the displayName
 * field.
 *
 * Permissions:
 *   - On first open we request access via `requestPermissionsAsync`.
 *   - If the user denies, we show a small explainer with a button to
 *     open the system Settings (`Contacts.presentAccessPickerAsync`
 *     on iOS 18+; otherwise a hint).
 *   - Names never leave the device — we never POST them anywhere.
 *     The picker is local UX sugar for the create-stock form.
 */
export function ContactPickerSheet({ visible, onClose, onPick }: Props) {
  const insets = useSafeAreaInsets();
  const [permission, setPermission] = useState<Contacts.PermissionResponse['status'] | 'unknown'>(
    'unknown',
  );
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      setPermission(status);
      if (status !== 'granted') {
        setContacts([]);
        return;
      }
      const { data } = await Contacts.getContactsAsync({
        // We only need names — pulling the full contact record would
        // be wasteful and would scare iOS into showing the "this app
        // wants all your data" warning copy on the system prompt.
        fields: [Contacts.Fields.FirstName, Contacts.Fields.LastName, Contacts.Fields.Name],
      });
      const rows: ContactRow[] = [];
      for (const c of data) {
        const name = (c.name ?? c.firstName ?? '').trim();
        if (!name) continue;
        rows.push({ id: c.id ?? `${rows.length}`, name });
      }
      // Sort alphabetically — natural address-book ordering. Dedupe
      // duplicates (contact frameworks happily ship the same name
      // twice if the user has both a phone + email card).
      const seen = new Set<string>();
      const deduped = rows
        .sort((a, b) => a.name.localeCompare(b.name))
        .filter((r) => {
          const key = r.name.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      setContacts(deduped);
    } catch (err) {
      console.warn('[stockwars] contacts load failed', err);
      Alert.alert(
        'Could not load contacts',
        "We couldn't read your contacts. Make sure Stock Wars has permission in Settings.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible && permission !== 'granted') {
      void load();
    }
  }, [visible, permission, load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return contacts;
    return contacts.filter((c) => c.name.toLowerCase().includes(q));
  }, [contacts, query]);

  function pick(name: string) {
    haptics.tap();
    onPick(name);
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
        >
          <View style={styles.dragHandle} />
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Use a contact</Text>
              <Text style={styles.sub}>Pick a name to drop into your stock.</Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={styles.closeBtn}
              accessibilityLabel="Close"
            >
              <X color={colors.textPrimary} size={18} strokeWidth={2.25} />
            </Pressable>
          </View>

          {permission === 'granted' ? (
            <>
              <View style={styles.searchBox}>
                <Search size={14} color={colors.textSecondary} strokeWidth={2.25} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search contacts…"
                  placeholderTextColor={colors.textSecondary}
                  style={styles.searchInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <FlatList
                data={filtered}
                keyExtractor={(c) => c.id}
                keyboardShouldPersistTaps="handled"
                style={styles.list}
                contentContainerStyle={styles.listContent}
                ItemSeparatorComponent={() => <View style={styles.divider} />}
                ListEmptyComponent={
                  <View style={styles.empty}>
                    <Text style={styles.emptyText}>
                      {loading
                        ? 'Reading your contacts…'
                        : query
                          ? `No contacts match "${query}".`
                          : 'No contacts found.'}
                    </Text>
                  </View>
                }
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => pick(item.name)}
                    style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarLetter}>{item.name.slice(0, 1).toUpperCase()}</Text>
                    </View>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {item.name}
                    </Text>
                  </Pressable>
                )}
              />
            </>
          ) : permission === 'unknown' ? (
            <View style={styles.permissionBox}>
              <Text style={styles.permissionText}>Requesting access…</Text>
            </View>
          ) : (
            <View style={styles.permissionBox}>
              <UserPlus color={colors.primary} size={28} strokeWidth={2.25} />
              <Text style={styles.permissionTitle}>Contacts access denied.</Text>
              <Text style={styles.permissionText}>
                Enable Contacts for Stock Wars in iOS Settings to suggest names from your address
                book. Names stay on your device.
              </Text>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  sub: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    height: 40,
  },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 14,
    paddingVertical: 0,
  },

  list: { flexGrow: 0 },
  listContent: { paddingBottom: spacing.md },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 60 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  rowPressed: { backgroundColor: withAlpha(colors.primary, 0.06), borderRadius: radius.sm },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: withAlpha(colors.primary, 0.15),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.35),
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: colors.primary, fontWeight: '800', fontSize: 14 },
  rowName: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },

  empty: { paddingVertical: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 13 },

  permissionBox: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  permissionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  permissionText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});
