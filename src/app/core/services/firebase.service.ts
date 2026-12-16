import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  setDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { environment } from '../../../environments/environment';
import type { FirebaseConfig } from '../../../environments/environment.model';
import type {
  AppSettings,
  CalendarEvent,
  PlannedDay,
} from '../models/calendar.models';

export const FIREBASE_CONFIG = new InjectionToken<FirebaseConfig>('FIREBASE_CONFIG', {
  providedIn: 'root',
  factory: () => environment.firebase,
});

export type SyncState = 'local' | 'syncing' | 'synced' | 'error';

export interface CloudSnapshotCallbacks {
  onSettings: (settings: Partial<AppSettings> | null) => void;
  onEvents: (events: CalendarEvent[]) => void;
  onPlannedDays: (days: PlannedDay[]) => void;
  onError: (error: Error) => void;
}

export interface BatchSyncOperations {
  settings?: AppSettings;
  upsertEvents?: CalendarEvent[];
  deleteEventIds?: string[];
  upsertPlannedDays?: PlannedDay[];
  deletePlannedDates?: string[];
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

@Injectable({ providedIn: 'root' })
export class FirebaseService {
  private readonly config = inject(FIREBASE_CONFIG);

  readonly isConfigured: boolean;
  readonly user = signal<User | null>(null);
  readonly authReady = signal(false);
  readonly syncState = signal<SyncState>('local');

  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Firestore | null = null;

  constructor() {
    this.isConfigured =
      !isJsdomEnvironment() &&
      Boolean(this.config.apiKey && this.config.projectId && this.config.appId);

    if (this.isConfigured) {
      this.app = initializeApp(this.config);
      this.auth = getAuth(this.app);
      this.db = getFirestore(this.app);
      onAuthStateChanged(this.auth, (firebaseUser) => {
        this.user.set(firebaseUser);
        this.authReady.set(true);
        if (!firebaseUser) {
          this.syncState.set('local');
        }
      });
    } else {
      this.authReady.set(true);
    }
  }

  async signInWithGoogle(): Promise<User | null> {
    if (!this.auth) return null;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await signInWithPopup(this.auth, provider);
    return credential.user;
  }

  async signOut(): Promise<void> {
    if (!this.auth) return;
    await signOut(this.auth);
    this.syncState.set('local');
  }

  async hasExistingCloudData(uid: string): Promise<boolean> {
    if (!this.db) return false;
    const [settingsSnap, eventsSnap, planSnap] = await Promise.all([
      getDoc(doc(this.db, 'users', uid, 'settings', 'app')),
      getDocs(collection(this.db, 'users', uid, 'events')),
      getDocs(collection(this.db, 'users', uid, 'plannedDays')),
    ]);
    return settingsSnap.exists() || !eventsSnap.empty || !planSnap.empty;
  }

  subscribeUserData(uid: string, callbacks: CloudSnapshotCallbacks): () => void {
    if (!this.db) return () => {};
    this.syncState.set('syncing');

    const unsubSettings = onSnapshot(
      doc(this.db, 'users', uid, 'settings', 'app'),
      (snap) => {
        this.syncState.set('synced');
        callbacks.onSettings(snap.exists() ? (snap.data() as Partial<AppSettings>) : null);
      },
      (err) => {
        this.syncState.set('error');
        callbacks.onError(err);
      },
    );

    const unsubEvents = onSnapshot(
      collection(this.db, 'users', uid, 'events'),
      (snap) => {
        this.syncState.set('synced');
        const items: CalendarEvent[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<CalendarEvent, 'id'>),
          id: d.id,
        }));
        callbacks.onEvents(items);
      },
      (err) => {
        this.syncState.set('error');
        callbacks.onError(err);
      },
    );

    const unsubPlan = onSnapshot(
      collection(this.db, 'users', uid, 'plannedDays'),
      (snap) => {
        this.syncState.set('synced');
        const items: PlannedDay[] = snap.docs.map((d) => ({
          ...(d.data() as Omit<PlannedDay, 'date'>),
          date: d.id,
        }));
        callbacks.onPlannedDays(items);
      },
      (err) => {
        this.syncState.set('error');
        callbacks.onError(err);
      },
    );

    return () => {
      unsubSettings();
      unsubEvents();
      unsubPlan();
    };
  }

  async saveSettings(uid: string, settings: AppSettings): Promise<void> {
    if (!this.db) return;
    this.syncState.set('syncing');
    try {
      await setDoc(
        doc(this.db, 'users', uid, 'settings', 'app'),
        this.serializeSettings(settings),
      );
      this.syncState.set('synced');
    } catch (error) {
      this.syncState.set('error');
      throw error;
    }
  }

  async saveEvent(uid: string, event: CalendarEvent): Promise<void> {
    if (!this.db) return;
    this.syncState.set('syncing');
    try {
      await setDoc(
        doc(this.db, 'users', uid, 'events', event.id),
        this.serializeEvent(event),
      );
      this.syncState.set('synced');
    } catch (error) {
      this.syncState.set('error');
      throw error;
    }
  }

  async deleteEvent(uid: string, eventId: string): Promise<void> {
    if (!this.db) return;
    this.syncState.set('syncing');
    try {
      await deleteDoc(doc(this.db, 'users', uid, 'events', eventId));
      this.syncState.set('synced');
    } catch (error) {
      this.syncState.set('error');
      throw error;
    }
  }

  async savePlannedDay(uid: string, day: PlannedDay): Promise<void> {
    if (!this.db) return;
    this.syncState.set('syncing');
    try {
      await setDoc(
        doc(this.db, 'users', uid, 'plannedDays', day.date),
        this.serializePlannedDay(day),
      );
      this.syncState.set('synced');
    } catch (error) {
      this.syncState.set('error');
      throw error;
    }
  }

  async deletePlannedDay(uid: string, dateKey: string): Promise<void> {
    if (!this.db) return;
    this.syncState.set('syncing');
    try {
      await deleteDoc(doc(this.db, 'users', uid, 'plannedDays', dateKey));
      this.syncState.set('synced');
    } catch (error) {
      this.syncState.set('error');
      throw error;
    }
  }

  async applyBatch(uid: string, ops: BatchSyncOperations): Promise<void> {
    if (!this.db) return;
    const db = this.db;
    const actions: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    if (ops.settings) {
      const payload = this.serializeSettings(ops.settings);
      actions.push((batch) => batch.set(doc(db, 'users', uid, 'settings', 'app'), payload));
    }
    for (const event of ops.upsertEvents ?? []) {
      const payload = this.serializeEvent(event);
      actions.push((batch) => batch.set(doc(db, 'users', uid, 'events', event.id), payload));
    }
    for (const eventId of ops.deleteEventIds ?? []) {
      actions.push((batch) => batch.delete(doc(db, 'users', uid, 'events', eventId)));
    }
    for (const day of ops.upsertPlannedDays ?? []) {
      const payload = this.serializePlannedDay(day);
      actions.push((batch) => batch.set(doc(db, 'users', uid, 'plannedDays', day.date), payload));
    }
    for (const dateKey of ops.deletePlannedDates ?? []) {
      actions.push((batch) => batch.delete(doc(db, 'users', uid, 'plannedDays', dateKey)));
    }

    if (actions.length === 0) return;

    this.syncState.set('syncing');
    try {
      const CHUNK_SIZE = 400;
      for (let index = 0; index < actions.length; index += CHUNK_SIZE) {
        const batch = writeBatch(db);
        for (const action of actions.slice(index, index + CHUNK_SIZE)) {
          action(batch);
        }
        await batch.commit();
      }
      this.syncState.set('synced');
    } catch (error) {
      this.syncState.set('error');
      throw error;
    }
  }

  private serializeSettings(settings: AppSettings): Record<string, unknown> {
    return {
      vacationYear: settings.vacationYear,
      allowancesByYear: settings.allowancesByYear,
      categories: settings.categories,
      hiddenCategoryIds: settings.hiddenCategoryIds,
      theme: settings.theme,
      municipalHoliday: settings.municipalHoliday ?? null,
      includeCarnival: settings.includeCarnival,
      includeAzores: settings.includeAzores === true,
      includeMadeira: settings.includeMadeira === true,
      showSchoolBreaks: settings.showSchoolBreaks === true,
      updatedAt: settings.updatedAt || new Date().toISOString(),
    };
  }

  private serializeEvent(event: CalendarEvent): Record<string, unknown> {
    const now = new Date().toISOString();
    return {
      title: event.title,
      date: event.date,
      endDate: event.endDate && event.endDate > event.date ? event.endDate : null,
      categoryId: event.categoryId,
      allDay: event.allDay,
      start: event.allDay ? '' : event.start,
      duration: event.allDay ? 0 : event.duration,
      notes: event.notes ?? '',
      repeat: event.repeat ?? 'none',
      repeatUntil: event.repeat !== 'none' && event.repeatUntil ? event.repeatUntil : null,
      exdates: Array.isArray(event.exdates) ? event.exdates.slice(0, 200) : [],
      reminderMinutes:
        typeof event.reminderMinutes === 'number' && Number.isInteger(event.reminderMinutes)
          ? event.reminderMinutes
          : null,
      sourcePlanDate: event.sourcePlanDate ?? null,
      createdAt: event.createdAt || now,
      updatedAt: event.updatedAt || now,
    };
  }

  private serializePlannedDay(day: PlannedDay): Record<string, unknown> {
    const isVacation = day.type === 'vacation';
    const approved = isVacation && (day.approved || day.status === 'approved');
    const portion =
      isVacation && (day.portion === 'am' || day.portion === 'pm') ? day.portion : 'full';
    const status = !isVacation
      ? 'draft'
      : approved
        ? 'approved'
        : day.status === 'requested'
          ? 'requested'
          : 'draft';
    return {
      date: day.date,
      year: day.year,
      type: day.type,
      portion,
      status,
      approved,
      note: day.note ?? '',
      updatedAt: day.updatedAt || new Date().toISOString(),
    };
  }
}
