import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import { buildSeedDoctors, buildSeedSlots, SEED_DEPARTMENTS } from './hospitalSeedData';
import { formatDateDisplay, formatTimeDisplay, getPeriodFromTime, isPastISTSlot } from './kannadaDateParser';
import type {
  AppNotification,
  Appointment,
  AppointmentStatus,
  AuditLog,
  AvailabilitySlot,
  BookingSource,
  Department,
  Doctor,
  Language,
  UserProfile,
} from '../types/hospital';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function ensureUserProfile(user: User, preferredLanguage: Language): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Patient').slice(0, 120),
      email: user.email || '',
      phone: '',
      preferredLanguage,
      role: 'patient',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchHospitalCatalog(): Promise<{
  departments: Department[];
  doctors: Doctor[];
  slots: AvailabilitySlot[];
  isSeeded: boolean;
}> {
  try {
    const [deptSnap, docSnap, slotSnap] = await Promise.all([
      getDocs(query(collection(db, 'departments'), limit(30))),
      getDocs(query(collection(db, 'doctors'), limit(60))),
      getDocs(query(collection(db, 'availability_slots'), limit(600))),
    ]);

    const departments = deptSnap.docs.map((d) => d.data() as Department);
    const doctors = docSnap.docs.map((d) => d.data() as Doctor);
    const slots = slotSnap.docs.map((d) => d.data() as AvailabilitySlot);

    return {
      departments,
      doctors,
      slots,
      isSeeded: departments.length > 0 && doctors.length > 0,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'departments');
  }
}

export async function seedHospitalCatalog(actorUid: string): Promise<void> {
  const departments = SEED_DEPARTMENTS;
  const doctors = buildSeedDoctors();
  const slots = buildSeedSlots(doctors);

  // Commit in batches <= 400 writes per batch
  const allOps: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  for (const dept of departments) {
    allOps.push({
      col: 'departments',
      id: dept.departmentId,
      data: { ...dept, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    });
  }

  for (const docItem of doctors) {
    allOps.push({
      col: 'doctors',
      id: docItem.doctorId,
      data: { ...docItem, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    });
  }

  for (const slot of slots) {
    allOps.push({
      col: 'availability_slots',
      id: slot.slotId,
      data: { ...slot, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    });
  }

  const auditId = makeId('log');
  allOps.push({
    col: 'audit_logs',
    id: auditId,
    data: {
      logId: auditId,
      actorUid,
      action: 'seed_initialized',
      targetCollection: 'departments',
      targetId: 'catalog_seed',
      summary: `Seeded ${departments.length} departments, ${doctors.length} doctors, and ${slots.length} slots.`,
      createdAt: serverTimestamp(),
    },
  });

  try {
    for (let i = 0; i < allOps.length; i += 350) {
      const chunk = allOps.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(doc(db, op.col, op.id), op.data);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'departments');
  }
}

export async function fetchUserAppointments(uid: string): Promise<Appointment[]> {
  try {
    const q = query(
      collection(db, 'appointments'),
      where('patientUid', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Appointment)
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'appointments');
  }
}

export async function fetchUserNotifications(uid: string): Promise<AppNotification[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AppNotification);
  } catch {
    // Fallback without composite index if index isn't created yet
    try {
      const q = query(
        collection(db, 'notifications'),
        where('userId', '==', uid),
        limit(30)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as AppNotification);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'notifications');
    }
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export interface BookAppointmentInput {
  patientUid: string;
  patientName: string;
  patientPhone: string;
  department: Department;
  doctor: Doctor;
  slotId: string;
  bookingSource: BookingSource;
  notes?: string;
}

export async function bookAppointmentTransaction(input: BookAppointmentInput): Promise<Appointment> {
  const { patientUid, patientName, patientPhone, department, doctor, slotId, bookingSource, notes } = input;

  // Duplicate booking check for same patient + doctor + date or slot
  const existingAppts = await fetchUserAppointments(patientUid);
  const slotRef = doc(db, 'availability_slots', slotId);

  const appointmentId = makeId('appt');
  const bookingCode = `ARS-${Math.floor(100000 + Math.random() * 900000)}`;
  const apptRef = doc(db, 'appointments', appointmentId);
  const notifId = makeId('notif');
  const notifRef = doc(db, 'notifications', notifId);
  const logId = makeId('log');
  const logRef = doc(db, 'audit_logs', logId);

  let createdAppointment: Appointment | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const slotSnap = await tx.get(slotRef);
      if (!slotSnap.exists()) {
        throw new Error('SLOT_NOT_FOUND');
      }
      const slotData = slotSnap.data() as AvailabilitySlot;
      if (slotData.isBlocked) {
        throw new Error('SLOT_BLOCKED');
      }
      if (slotData.isBooked) {
        throw new Error('SLOT_ALREADY_BOOKED');
      }
      if (isPastISTSlot(slotData.date, slotData.time)) {
        throw new Error('PAST_SLOT');
      }

      const duplicate = existingAppts.find(
        (a) =>
          a.status === 'confirmed' &&
          (a.slotId === slotId || (a.doctorId === doctor.doctorId && a.date === slotData.date))
      );
      if (duplicate) {
        throw new Error('DUPLICATE_BOOKING');
      }

      const newAppointment: Appointment = {
        appointmentId,
        bookingCode,
        patientUid,
        patientName: patientName.trim().slice(0, 120),
        patientPhone: (patientPhone || '').trim().slice(0, 20),
        departmentId: department.departmentId,
        departmentNameEn: department.nameEn,
        departmentNameKn: department.nameKn,
        doctorId: doctor.doctorId,
        doctorNameEn: doctor.nameEn,
        doctorNameKn: doctor.nameKn,
        slotId,
        date: slotData.date,
        time: slotData.time,
        consultationFee: doctor.consultationFee,
        status: 'confirmed',
        bookingSource,
        notes: (notes || '').trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(apptRef, newAppointment);
      tx.update(slotRef, {
        isBooked: true,
        bookedByUid: patientUid,
        appointmentId,
        updatedAt: serverTimestamp(),
      });

      const notif: AppNotification = {
        notificationId: notifId,
        userId: patientUid,
        appointmentId,
        titleEn: `Appointment Confirmed (${bookingCode})`,
        titleKn: `ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ (${bookingCode})`,
        messageEn: `${doctor.nameEn} · ${formatDateDisplay(slotData.date, 'en')} at ${formatTimeDisplay(slotData.time, 'en')}`,
        messageKn: `${doctor.nameKn} · ${formatDateDisplay(slotData.date, 'kn')} ${formatTimeDisplay(slotData.time, 'kn')}ಕ್ಕೆ`,
        type: 'booked',
        isRead: false,
        createdAt: serverTimestamp(),
      };
      tx.set(notifRef, notif);

      const log: AuditLog = {
        logId,
        actorUid: patientUid,
        action: 'appointment_created',
        targetCollection: 'appointments',
        targetId: appointmentId,
        summary: `Booked ${bookingCode} (${bookingSource}) with ${doctor.nameEn} on ${slotData.date} ${slotData.time}`,
        createdAt: serverTimestamp(),
      };
      tx.set(logRef, log);

      createdAppointment = newAppointment;
    });

    if (!createdAppointment) {
      throw new Error('TRANSACTION_FAILED');
    }
    return createdAppointment;
  } catch (err) {
    if (
      err instanceof Error &&
      ['SLOT_NOT_FOUND', 'SLOT_BLOCKED', 'SLOT_ALREADY_BOOKED', 'PAST_SLOT', 'DUPLICATE_BOOKING'].includes(
        err.message
      )
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `appointments/${appointmentId}`);
  }
}

export async function cancelAppointmentTransaction(
  actorUid: string,
  appointment: Appointment
): Promise<void> {
  const apptRef = doc(db, 'appointments', appointment.appointmentId);
  const slotRef = doc(db, 'availability_slots', appointment.slotId);
  const notifId = makeId('notif');
  const notifRef = doc(db, 'notifications', notifId);
  const logId = makeId('log');
  const logRef = doc(db, 'audit_logs', logId);

  try {
    await runTransaction(db, async (tx) => {
      const apptSnap = await tx.get(apptRef);
      if (!apptSnap.exists()) throw new Error('APPOINTMENT_NOT_FOUND');
      const apptData = apptSnap.data() as Appointment;
      if (apptData.status !== 'confirmed') throw new Error('INVALID_STATUS_TRANSITION');

      const slotSnap = await tx.get(slotRef);

      tx.update(apptRef, {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });

      if (slotSnap.exists()) {
        const sData = slotSnap.data() as AvailabilitySlot;
        if (sData.isBooked && sData.appointmentId === appointment.appointmentId) {
          tx.update(slotRef, {
            isBooked: false,
            bookedByUid: '',
            appointmentId: '',
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.set(notifRef, {
        notificationId: notifId,
        userId: appointment.patientUid,
        appointmentId: appointment.appointmentId,
        titleEn: `Appointment Cancelled (${appointment.bookingCode})`,
        titleKn: `ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ರದ್ದುಗೊಂಡಿದೆ (${appointment.bookingCode})`,
        messageEn: `${appointment.doctorNameEn} on ${formatDateDisplay(appointment.date, 'en')} was cancelled.`,
        messageKn: `${appointment.doctorNameKn} (${formatDateDisplay(appointment.date, 'kn')}) ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ರದ್ದುಗೊಂಡಿದೆ.`,
        type: 'cancelled',
        isRead: false,
        createdAt: serverTimestamp(),
      } satisfies AppNotification);

      tx.set(logRef, {
        logId,
        actorUid,
        action: 'appointment_cancelled',
        targetCollection: 'appointments',
        targetId: appointment.appointmentId,
        summary: `Cancelled appointment ${appointment.bookingCode}`,
        createdAt: serverTimestamp(),
      } satisfies AuditLog);
    });
  } catch (err) {
    if (err instanceof Error && ['APPOINTMENT_NOT_FOUND', 'INVALID_STATUS_TRANSITION'].includes(err.message)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointment.appointmentId}`);
  }
}

export async function rescheduleAppointmentTransaction(
  actorUid: string,
  appointment: Appointment,
  newSlot: AvailabilitySlot
): Promise<void> {
  if (isPastISTSlot(newSlot.date, newSlot.time)) {
    throw new Error('PAST_SLOT');
  }
  const apptRef = doc(db, 'appointments', appointment.appointmentId);
  const oldSlotRef = doc(db, 'availability_slots', appointment.slotId);
  const newSlotRef = doc(db, 'availability_slots', newSlot.slotId);
  const notifId = makeId('notif');
  const notifRef = doc(db, 'notifications', notifId);
  const logId = makeId('log');
  const logRef = doc(db, 'audit_logs', logId);

  try {
    await runTransaction(db, async (tx) => {
      const [apptSnap, oldSlotSnap, newSlotSnap] = await Promise.all([
        tx.get(apptRef),
        tx.get(oldSlotRef),
        tx.get(newSlotRef),
      ]);

      if (!apptSnap.exists()) throw new Error('APPOINTMENT_NOT_FOUND');
      const apptData = apptSnap.data() as Appointment;
      if (apptData.status !== 'confirmed') throw new Error('INVALID_STATUS_TRANSITION');
      if (!newSlotSnap.exists()) throw new Error('SLOT_NOT_FOUND');

      const newSlotData = newSlotSnap.data() as AvailabilitySlot;
      if (newSlotData.isBooked || newSlotData.isBlocked) {
        throw new Error('SLOT_ALREADY_BOOKED');
      }

      if (oldSlotSnap.exists() && oldSlotRef.id !== newSlotRef.id) {
        tx.update(oldSlotRef, {
          isBooked: false,
          bookedByUid: '',
          appointmentId: '',
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(newSlotRef, {
        isBooked: true,
        bookedByUid: appointment.patientUid,
        appointmentId: appointment.appointmentId,
        updatedAt: serverTimestamp(),
      });

      tx.update(apptRef, {
        slotId: newSlotData.slotId,
        date: newSlotData.date,
        time: newSlotData.time,
        updatedAt: serverTimestamp(),
      });

      tx.set(notifRef, {
        notificationId: notifId,
        userId: appointment.patientUid,
        appointmentId: appointment.appointmentId,
        titleEn: `Appointment Rescheduled (${appointment.bookingCode})`,
        titleKn: `ಅಪಾಯಿಂಟ್ಮೆಂಟ್ ಸಮಯ ಬದಲಾಗಿದೆ (${appointment.bookingCode})`,
        messageEn: `Moved to ${formatDateDisplay(newSlotData.date, 'en')} at ${formatTimeDisplay(newSlotData.time, 'en')}.`,
        messageKn: `ಹೊಸ ಸಮಯ: ${formatDateDisplay(newSlotData.date, 'kn')} ${formatTimeDisplay(newSlotData.time, 'kn')}ಕ್ಕೆ.`,
        type: 'rescheduled',
        isRead: false,
        createdAt: serverTimestamp(),
      } satisfies AppNotification);

      tx.set(logRef, {
        logId,
        actorUid,
        action: 'appointment_rescheduled',
        targetCollection: 'appointments',
        targetId: appointment.appointmentId,
        summary: `Rescheduled ${appointment.bookingCode} to ${newSlotData.date} ${newSlotData.time}`,
        createdAt: serverTimestamp(),
      } satisfies AuditLog);
    });
  } catch (err) {
    if (
      err instanceof Error &&
      ['APPOINTMENT_NOT_FOUND', 'INVALID_STATUS_TRANSITION', 'SLOT_NOT_FOUND', 'SLOT_ALREADY_BOOKED', 'PAST_SLOT'].includes(
        err.message
      )
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointment.appointmentId}`);
  }
}

// --- Admin Queries & Mutations ---

export async function fetchAllAppointmentsAdmin(): Promise<Appointment[]> {
  try {
    const snap = await getDocs(query(collection(db, 'appointments'), limit(250)));
    return snap.docs
      .map((d) => d.data() as Appointment)
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'appointments');
  }
}

export async function fetchAllAuditLogsAdmin(): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as AuditLog);
  } catch {
    try {
      const snap = await getDocs(query(collection(db, 'audit_logs'), limit(80)));
      return snap.docs.map((d) => d.data() as AuditLog);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'audit_logs');
    }
  }
}

export async function adminUpdateAppointmentStatus(
  actorUid: string,
  appointment: Appointment,
  status: AppointmentStatus
): Promise<void> {
  try {
    if (status === 'cancelled' && appointment.status === 'confirmed') {
      await cancelAppointmentTransaction(actorUid, appointment);
      return;
    }
    await updateDoc(doc(db, 'appointments', appointment.appointmentId), {
      status,
      updatedAt: serverTimestamp(),
    });
    const logId = makeId('log');
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      actorUid,
      action: status === 'completed' ? 'appointment_completed' : 'appointment_cancelled',
      targetCollection: 'appointments',
      targetId: appointment.appointmentId,
      summary: `Admin marked ${appointment.bookingCode} as ${status}`,
      createdAt: serverTimestamp(),
    } satisfies AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointment.appointmentId}`);
  }
}

export async function adminSaveDoctor(actorUid: string, doctor: Doctor, isNew: boolean): Promise<void> {
  const ref = doc(db, 'doctors', doctor.doctorId);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...doctor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Generate slots for the new doctor
      const slots = buildSeedSlots([doctor]);
      const batch = writeBatch(db);
      for (const slot of slots) {
        batch.set(doc(db, 'availability_slots', slot.slotId), {
          ...slot,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      await updateDoc(ref, {
        nameEn: doctor.nameEn,
        nameKn: doctor.nameKn,
        departmentId: doctor.departmentId,
        qualification: doctor.qualification,
        experienceYears: doctor.experienceYears,
        consultationFee: doctor.consultationFee,
        languages: doctor.languages,
        availableDates: doctor.availableDates,
        availableTimeSlots: doctor.availableTimeSlots,
        isAvailable: doctor.isAvailable,
        updatedAt: serverTimestamp(),
      });
    }
    const logId = makeId('log');
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      actorUid,
      action: 'doctor_updated',
      targetCollection: 'doctors',
      targetId: doctor.doctorId,
      summary: `${isNew ? 'Added' : 'Updated'} doctor ${doctor.nameEn}`,
      createdAt: serverTimestamp(),
    } satisfies AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `doctors/${doctor.doctorId}`);
  }
}

export async function adminToggleDepartmentActive(
  actorUid: string,
  dept: Department
): Promise<void> {
  try {
    await updateDoc(doc(db, 'departments', dept.departmentId), {
      isActive: !dept.isActive,
      updatedAt: serverTimestamp(),
    });
    const logId = makeId('log');
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      actorUid,
      action: 'department_updated',
      targetCollection: 'departments',
      targetId: dept.departmentId,
      summary: `Set department ${dept.nameEn} active=${!dept.isActive}`,
      createdAt: serverTimestamp(),
    } satisfies AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `departments/${dept.departmentId}`);
  }
}

export async function adminToggleSlotBlock(
  actorUid: string,
  slot: AvailabilitySlot
): Promise<void> {
  try {
    await updateDoc(doc(db, 'availability_slots', slot.slotId), {
      isBlocked: !slot.isBlocked,
      updatedAt: serverTimestamp(),
    });
    const logId = makeId('log');
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      actorUid,
      action: 'slot_updated',
      targetCollection: 'availability_slots',
      targetId: slot.slotId,
      summary: `${!slot.isBlocked ? 'Blocked' : 'Unblocked'} slot ${slot.date} ${slot.time} for ${slot.doctorId}`,
      createdAt: serverTimestamp(),
    } satisfies AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `availability_slots/${slot.slotId}`);
  }
}

export async function adminAddCustomSlot(
  actorUid: string,
  doctor: Doctor,
  date: string,
  time: string
): Promise<void> {
  const slotId = `${doctor.doctorId}_${date}_${time.replace(':', '')}`;
  const slot: AvailabilitySlot = {
    slotId,
    doctorId: doctor.doctorId,
    departmentId: doctor.departmentId,
    date,
    time,
    period: getPeriodFromTime(time),
    isBooked: false,
    isBlocked: false,
    bookedByUid: '',
    appointmentId: '',
  };
  try {
    await setDoc(doc(db, 'availability_slots', slotId), {
      ...slot,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const logId = makeId('log');
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      actorUid,
      action: 'slot_updated',
      targetCollection: 'availability_slots',
      targetId: slotId,
      summary: `Added slot ${date} ${time} for ${doctor.nameEn}`,
      createdAt: serverTimestamp(),
    } satisfies AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `availability_slots/${slotId}`);
  }
}
