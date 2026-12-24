export type Language = 'en' | 'ar';
export type AgreementStatus = 'draft' | 'awaiting_signature' | 'signed' | 'returned';
export type RatePlan = 'daily' | 'weekly' | 'monthly';
export type VehicleClass = 'salon' | '4wd';
export type DamageType = 'scratch' | 'dent' | 'crack' | 'missing';
export type ConditionChoice = 'clean' | 'not_clean' | '';
export type LeftDocOption = 'id_card' | 'passport' | 'none';

export interface DamageMarker {
  id: string;
  x: number; // percentage 0-100 across the SVG diagram viewBox
  y: number; // percentage 0-100 down the SVG diagram viewBox
  type: DamageType;
  note?: string;
}

export interface UploadedDocImage {
  id: string;
  label: 'id_front' | 'id_back';
  dataUrl: string;
  name: string;
  addedAt: string;
  sizeBytes?: number;
  contentType?: string;
}

export interface FleetVehicle {
  id: string;
  name: string;
  plateCode: string;
  plateNumber: string;
  fullPlate: string;
  colour: string;
  vehicleClass: VehicleClass;
  dailyRateOmr: string;
  weeklyRateOmr: string;
  monthlyRateOmr: string;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CustomerAccessStatus = 'none' | 'active' | 'expired' | 'revoked' | 'locked' | 'signed';

export interface RentalAgreement {
  id: string;
  signToken: string;
  signTokenExpiresAt?: string | null;
  signTokenActive?: boolean;
  signTokenUsedAt?: string | null;
  accessStatus?: CustomerAccessStatus;
  linkCreatedAt?: string | null;
  linkExpiresAt?: string | null;
  revisionNo?: number;
  failedAttempts?: number;
  maxAttempts?: number;
  status: AgreementStatus;
  createdAt: string;
  updatedAt: string;
  signedAt?: string;

  // Step 1: Agreement & Renter
  agreementNumber: string;
  agreementDate: string;
  renterName: string;
  driverName: string;
  sameAsRenter: boolean;
  countryCode: string;
  telephone: string;
  email: string;
  address: string;
  jobWorkAddress: string;

  // Driving licence
  licenceNo: string;
  licencePlaceOfIssue: string;
  licenceDateOfIssue: string;
  licenceExpiryDate: string;

  // Passport & identity details
  passportNo: string;
  idCivilCardNo: string;
  passportPlaceOfIssue: string;
  visaNo: string;
  passportExpiryDate: string;
  visaExpiryDate: string;
  nationality: string;
  dateOfBirth: string;

  // Uploaded identity photos
  docImages: UploadedDocImage[];
  uploadedIdSides?: Array<'id_front' | 'id_back'>;

  // Step 2: Vehicle & Rental
  typeOfVehicle: string;
  vehicleClass: VehicleClass;
  plateNumber: string;
  colour: string;
  insuranceFullCover: boolean;
  insuranceThirdParty: boolean;
  insuranceFull: boolean;
  zoneOman: boolean;
  zoneUAE: boolean;

  ratePlan: RatePlan;
  fromDate: string;
  toDate: string;
  totalDays: number;
  perDayOmr: string;
  perWeekOmr: string;
  perMonthOmr: string;
  dateOut: string;
  timeOut: string;
  timeOutMeridiem: 'AM' | 'PM';
  mileageOut: string;
  dateOfReturn: string;
  timeOfReturn: string;
  timeReturnMeridiem: 'AM' | 'PM';
  mileageReturn: string;
  freeKmOverride: string;

  // Payment & charges (OMR)
  netReceived: string;
  excessKmChargesOverride: string;
  petrol: string;
  washing: string;
  insuranceFee: string;
  penalty: string;

  // Fuel & Vehicle Handover Checklist
  fuelOut?: string;
  fuelReturn?: string;
  depositOmr?: string;
  paymentMethod?: 'cash' | 'card' | 'bank_transfer' | 'pending';
  checklist?: {
    mulkia: boolean;
    spareTyre: boolean;
    jackTools: boolean;
    warningTriangle: boolean;
    firstAid: boolean;
    floorMats: boolean;
  };

  // Step 3: Inspection & Signatures
  conditionBefore: ConditionChoice;
  conditionAfter: ConditionChoice;
  damageNotes: string;
  additionalDamageNotes: string;
  damageMarkers: DamageMarker[];

  leftDocumentOption: LeftDocOption;
  hirerName: string;
  hirerSignature: string;
  inChargeHandoverDate: string;
  inChargeHandoverSignature: string;
  inChargeReceiptDate: string;
  inChargeReceiptSignature: string;
}

export interface ComputedTotals {
  totalDays: number;
  totalKm: number;
  freeKm: number;
  excessKm: number;
  billableKm: number;
  excessKmRateOmr: number;
  computedExcessCharge: number;
  baseRentalOmr: number;
  petrolOmr: number;
  washingOmr: number;
  insuranceOmr: number;
  penaltyOmr: number;
  excessChargeOmr: number;
  grandTotalOmr: number;
  netReceivedOmr: number;
  balanceOmr: number;
}

function parseNum(value: string | number | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (!value) return 0;
  const cleaned = String(value).replace(/,/g, '').trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function calcDaysBetween(fromDate: string, toDate: string): number {
  if (!fromDate || !toDate) return 0;
  const start = new Date(`${fromDate}T00:00:00`);
  const end = new Date(`${toDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff);
}

export function formatOmr(value: number): string {
  if (!Number.isFinite(value)) return '0.000';
  return value.toFixed(3);
}

export function computeAgreementTotals(a: RentalAgreement): ComputedTotals {
  const derivedDays = a.totalDays > 0 ? a.totalDays : calcDaysBetween(a.fromDate, a.toDate);
  const totalDays = Math.max(0, derivedDays);

  const mOut = parseNum(a.mileageOut);
  const mRet = parseNum(a.mileageReturn);
  const hasReturnMileage = a.mileageReturn.trim() !== '' && mRet >= mOut && mOut >= 0;
  const totalKm = hasReturnMileage ? mRet - mOut : 0;

  let defaultFreeKm = totalDays * 200;
  if (a.ratePlan === 'weekly') {
    defaultFreeKm = Math.max(1, Math.ceil(totalDays / 7)) * 1400;
  } else if (a.ratePlan === 'monthly') {
    defaultFreeKm = Math.max(1, Math.ceil(totalDays / 30)) * 4000;
  }

  const freeKm = a.freeKmOverride.trim() !== '' ? Math.max(0, parseNum(a.freeKmOverride)) : defaultFreeKm;
  const excessKm = hasReturnMileage ? Math.max(0, totalKm - freeKm) : 0;
  const excessKmRateOmr = a.vehicleClass === '4wd' ? 0.075 : 0.05;
  const computedExcessCharge = excessKm * excessKmRateOmr;

  const perDay = parseNum(a.perDayOmr);
  const perWeek = parseNum(a.perWeekOmr);
  const perMonth = parseNum(a.perMonthOmr);

  let baseRentalOmr = 0;
  if (a.ratePlan === 'daily') {
    baseRentalOmr = perDay * (totalDays || 1);
  } else if (a.ratePlan === 'weekly') {
    const weeks = Math.max(1, Math.ceil((totalDays || 7) / 7));
    baseRentalOmr = perWeek > 0 ? perWeek * weeks : perDay * (totalDays || 7);
  } else {
    const months = Math.max(1, Math.ceil((totalDays || 30) / 30));
    baseRentalOmr = perMonth > 0 ? perMonth * months : perDay * (totalDays || 30);
  }

  // Owner decides manually: excess KM is only charged when an explicit amount is entered.
  const excessChargeOmr =
    a.excessKmChargesOverride.trim() !== ''
      ? Math.max(0, parseNum(a.excessKmChargesOverride))
      : 0;
  const billableKm = excessChargeOmr > 0 ? excessKm : 0;
  const petrolOmr = Math.max(0, parseNum(a.petrol));
  const washingOmr = Math.max(0, parseNum(a.washing));
  const insuranceOmr = Math.max(0, parseNum(a.insuranceFee));
  const penaltyOmr = Math.max(0, parseNum(a.penalty));

  const grandTotalOmr =
    baseRentalOmr + excessChargeOmr + petrolOmr + washingOmr + insuranceOmr + penaltyOmr;
  const netReceivedOmr = Math.max(0, parseNum(a.netReceived));
  const balanceOmr = grandTotalOmr - netReceivedOmr;

  return {
    totalDays,
    totalKm,
    freeKm,
    excessKm,
    billableKm,
    excessKmRateOmr,
    computedExcessCharge,
    baseRentalOmr,
    petrolOmr,
    washingOmr,
    insuranceOmr,
    penaltyOmr,
    excessChargeOmr,
    grandTotalOmr,
    netReceivedOmr,
    balanceOmr,
  };
}

export function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const day = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function createEmptyAgreement(nextNumber: string): RentalAgreement {
  const today = getTodayIso();
  const returnDay = addDaysIso(today, 2);
  const now = new Date().toISOString();
  const nowTime = new Date();
  const hours = nowTime.getHours();
  const rawMin = nowTime.getMinutes();
  const roundedMin = rawMin < 15 ? '00' : rawMin < 30 ? '15' : rawMin < 45 ? '30' : '45';
  const meridiem: 'AM' | 'PM' = hours >= 12 ? 'PM' : 'AM';
  const hr12 = String(hours % 12 || 12).padStart(2, '0');

  return {
    id: `agr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    signToken: '',
    status: 'draft',
    createdAt: now,
    updatedAt: now,

    agreementNumber: nextNumber,
    agreementDate: today,
    renterName: '',
    driverName: '',
    sameAsRenter: true,
    countryCode: '+968',
    telephone: '',
    email: '',
    address: 'Muscat',
    jobWorkAddress: '',

    licenceNo: '',
    licencePlaceOfIssue: 'Oman',
    licenceDateOfIssue: '',
    licenceExpiryDate: '',

    passportNo: '',
    idCivilCardNo: '',
    passportPlaceOfIssue: 'Oman',
    visaNo: '',
    passportExpiryDate: '',
    visaExpiryDate: '',
    nationality: 'Omani',
    dateOfBirth: '',

    docImages: [],

    typeOfVehicle: '',
    vehicleClass: 'salon',
    plateNumber: '',
    colour: 'White',
    insuranceFullCover: true,
    insuranceThirdParty: false,
    insuranceFull: false,
    zoneOman: true,
    zoneUAE: false,

    ratePlan: 'daily',
    fromDate: today,
    toDate: returnDay,
    totalDays: 2,
    perDayOmr: '30.000',
    perWeekOmr: '',
    perMonthOmr: '',
    dateOut: today,
    timeOut: `${hr12}:${roundedMin}`,
    timeOutMeridiem: meridiem,
    mileageOut: '',
    dateOfReturn: returnDay,
    timeOfReturn: `${hr12}:${roundedMin}`,
    timeReturnMeridiem: meridiem,
    mileageReturn: '',
    freeKmOverride: '',

    netReceived: '',
    excessKmChargesOverride: '',
    petrol: '',
    washing: '',
    insuranceFee: '',
    penalty: '',

    fuelOut: 'F',
    fuelReturn: '',
    depositOmr: '',
    paymentMethod: 'cash',
    checklist: {
      mulkia: true,
      spareTyre: true,
      jackTools: true,
      warningTriangle: true,
      firstAid: true,
      floorMats: true,
    },

    conditionBefore: 'clean',
    conditionAfter: '',
    damageNotes: '',
    additionalDamageNotes: '',
    damageMarkers: [],

    leftDocumentOption: 'id_card',
    hirerName: '',
    hirerSignature: '',
    inChargeHandoverDate: today,
    inChargeHandoverSignature: '',
    inChargeReceiptDate: '',
    inChargeReceiptSignature: '',
  };
}
