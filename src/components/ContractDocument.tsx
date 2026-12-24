import React from 'react';
import { BmLogo } from './BmLogo';
import { ProtectedImage } from './ProtectedImage';
import { VehicleDamageDiagram } from './VehicleDamageDiagram';
import { ARABIC_TERMS, COMPANY_INFO, ENGLISH_TERMS } from '../data/contractTerms';
import {
  computeAgreementTotals,
  formatDisplayDate,
  formatOmr,
  type RentalAgreement,
} from '../types/agreement';

interface ContractDocumentProps {
  agreement: RentalAgreement;
  /** Optional ref collector for html-to-image PDF export */
  pageRefs?: React.MutableRefObject<Array<HTMLDivElement | null>>;
  /** When set, shows only a single page (1..4) for preview tabs */
  visiblePage?: number;
  /** Fixed pixel width for A4 capture (`794px` = 210mm @ 96dpi) */
  captureMode?: boolean;
}

function ContractHeader() {
  return (
    <div
      className="flex items-center justify-between gap-4 px-7 py-4 text-white"
      style={{ backgroundColor: '#0D2538' }}
    >
      <div className="flex items-center gap-4 min-w-0">
        <div className="shrink-0">
          <BmLogo variant="onDark" className="h-11 w-auto" />
        </div>
        <div className="min-w-0">
          <div className="text-[14px] font-bold tracking-wide leading-tight whitespace-nowrap">
            {COMPANY_INFO.nameEn}
          </div>
          <div className="text-[9.5px] text-slate-200/90 mt-1 tabular-nums leading-snug">
            C.R. {COMPANY_INFO.cr} &nbsp;|&nbsp; P.O. Box {COMPANY_INFO.poBox} &nbsp;|&nbsp; P.C. {COMPANY_INFO.pc} &nbsp;|&nbsp; {COMPANY_INFO.countryEn}
          </div>
          <div className="text-[9.5px] text-slate-200/90 tabular-nums leading-snug">
            {COMPANY_INFO.phones.join('  |  ')}
          </div>
        </div>
      </div>
      <div className="contract-ar text-right shrink-0">
        <div className="text-[16px] font-bold leading-snug text-white">
          {COMPANY_INFO.nameAr}
        </div>
        <div className="text-[9.5px] text-amber-200/90 mt-0.5 tabular-nums">
          س.ت: {COMPANY_INFO.cr} &nbsp;|&nbsp; {COMPANY_INFO.countryAr}
        </div>
      </div>
    </div>
  );
}

function ContractFooter({ pageNum, note }: { pageNum: number; note?: string }) {
  return (
    <div className="mt-auto px-7 pb-4 pt-2 flex items-center justify-between border-t border-slate-200/80 text-[9px] text-slate-500">
      <span>{note || 'BM Car Rental  |  Rent A Car Agreement'}</span>
      <span className="font-mono tabular-nums">{pageNum} / 4</span>
    </div>
  );
}

function SectionBar({ en, ar, compact = false }: { en: string; ar: string; compact?: boolean }) {
  return (
    <div
      className={`flex items-center justify-between px-3 rounded-sm ${compact ? 'py-0.5 mb-1.5' : 'py-1 mb-2'}`}
      style={{ backgroundColor: '#E6F2F0' }}
    >
      <span className={`${compact ? 'text-[10.5px]' : 'text-[11px]'} font-bold text-[#0D2538]`}>{en}</span>
      <span className={`contract-ar ${compact ? 'text-[10.5px]' : 'text-[11px]'} font-bold text-[#0D2538]`}>{ar}</span>
    </div>
  );
}

function FieldBox({
  en,
  ar,
  value,
  mono = false,
  compact = false,
  className = '',
}: {
  en: string;
  ar: string;
  value?: string | number;
  mono?: boolean;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-2 mb-0.5">
        <span className={`${compact ? 'text-[8.5px]' : 'text-[9px]'} font-semibold text-[#0D2538] truncate`}>{en}</span>
        <span className={`contract-ar ${compact ? 'text-[8.5px]' : 'text-[9px]'} font-medium text-slate-600 shrink-0`}>{ar}</span>
      </div>
      <div
        className={`w-full ${compact ? 'min-h-[24px] text-[10px]' : 'min-h-[28px] text-[10.5px]'} rounded-[3px] border border-slate-300 bg-[#F2F6FA] px-2 flex items-center font-medium text-[#0D2538] ${
          mono ? 'font-mono tabular-nums' : ''
        }`}
      >
        {value !== undefined && value !== '' ? String(value) : '\u00A0'}
      </div>
    </div>
  );
}

function CheckMark({ checked, en, ar }: { checked: boolean; en: string; ar: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[9.5px] text-[#0D2538]">
      <div className="flex items-center gap-1.5">
        <span
          className={`inline-flex items-center justify-center w-3.5 h-3.5 border rounded-[2px] text-[9px] font-bold leading-none ${
            checked
              ? 'bg-[#0B6E5F] border-[#0B6E5F] text-white'
              : 'bg-[#F2F6FA] border-slate-400 text-transparent'
          }`}
        >
          ✓
        </span>
        <span className="font-medium">{en}</span>
      </div>
      <span className="contract-ar text-slate-600 text-[9.5px]">{ar}</span>
    </div>
  );
}

export function ContractDocument({
  agreement,
  pageRefs,
  visiblePage,
  captureMode = false,
}: ContractDocumentProps) {
  const totals = computeAgreementTotals(agreement);
  const fullPhone = [agreement.countryCode, agreement.telephone].filter(Boolean).join(' ').trim();

  const pageClass = captureMode
    ? 'contract-sheet print-page flex flex-col bg-white overflow-hidden'
    : 'contract-sheet print-page flex flex-col bg-white rounded-lg border border-bm-border shadow-sm overflow-hidden';

  const pageStyle: React.CSSProperties = captureMode
    ? { width: '794px', height: '1123px' }
    : { width: '100%', maxWidth: '794px', aspectRatio: '210 / 297' };

  const shouldShow = (num: number) => visiblePage === undefined || visiblePage === num;

  const setRef = (idx: number) => (el: HTMLDivElement | null) => {
    if (pageRefs) {
      pageRefs.current[idx] = el;
    }
  };

  return (
    <div
      data-agreement-id={agreement.id}
      className={captureMode ? 'flex flex-col gap-0' : 'flex flex-col gap-5 items-center'}
    >
      {/* PAGE 1: Exact fields from customer scan (Renter, Driver, Licence, Passport & ID) */}
      {shouldShow(1) && (
        <div ref={setRef(0)} className={pageClass} style={pageStyle}>
          <ContractHeader />
          <div className="px-7 pt-6 pb-4 flex-1 flex flex-col gap-5 overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-[20px] font-bold text-[#0D2538] leading-tight">
                  Rent A Car Agreement
                </h2>
                <p className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  No. {agreement.agreementNumber || '0000'}
                </p>
              </div>
              <div className="contract-ar text-right">
                <h2 className="text-[20px] font-bold text-[#0D2538] leading-tight">
                  عقد تأجير سيارة
                </h2>
                <p className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  رقم: {agreement.agreementNumber || '0000'}
                </p>
              </div>
            </div>

            {/* Renter & Driver details */}
            <div>
              <SectionBar en="Renter & Driver" ar="بيانات المستأجر والسائق" />
              <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                <FieldBox en="Rented Name" ar="اسم المستأجر" value={agreement.renterName} />
                <FieldBox
                  en="Driver Name"
                  ar="اسم السائق"
                  value={agreement.sameAsRenter ? agreement.renterName : agreement.driverName}
                />
                <FieldBox en="Address" ar="العنوان" value={agreement.address} />
                <FieldBox en="Tel" ar="هاتف" value={fullPhone} mono />
                <FieldBox
                  en="Job / Address"
                  ar="عنوان العمل"
                  value={agreement.jobWorkAddress}
                  className="col-span-2"
                />
              </div>
            </div>

            {/* Driving Licence */}
            <div>
              <SectionBar en="Driving Licence" ar="رخصة قيادة" />
              <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                <FieldBox en="Licence No" ar="رخصة قيادة رقم" value={agreement.licenceNo} mono />
                <FieldBox en="Place of Issue" ar="مكان الإصدار" value={agreement.licencePlaceOfIssue} />
                <FieldBox
                  en="Date of Issue"
                  ar="تاريخ الإصدار"
                  value={formatDisplayDate(agreement.licenceDateOfIssue)}
                  mono
                />
                <FieldBox
                  en="Exp. Date"
                  ar="تاريخ الإنتهاء"
                  value={formatDisplayDate(agreement.licenceExpiryDate)}
                  mono
                />
              </div>
            </div>

            {/* Passport & ID Details */}
            <div>
              <SectionBar en="Passport & ID Details" ar="بيانات جواز السفر والبطاقة الشخصية" />
              <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                <FieldBox en="ID / Civil Card No" ar="رقم البطاقة الشخصية" value={agreement.idCivilCardNo} mono />
                <FieldBox en="Passport No" ar="رقم الجواز" value={agreement.passportNo} mono />
                <FieldBox en="Place of Issue" ar="مكان الإصدار" value={agreement.passportPlaceOfIssue} />
                <FieldBox
                  en="Date of Expiry"
                  ar="تاريخ الإنتهاء"
                  value={formatDisplayDate(agreement.passportExpiryDate)}
                  mono
                />
                <FieldBox en="Visa No" ar="رقم التأشيرة" value={agreement.visaNo} mono />
                <FieldBox
                  en="Visa Date of Expiry"
                  ar="تاريخ إنتهاء التأشيرة"
                  value={formatDisplayDate(agreement.visaExpiryDate)}
                  mono
                />
                <FieldBox en="Nationality" ar="الجنسية" value={agreement.nationality} />
                <FieldBox
                  en="Date of Birth"
                  ar="تاريخ الميلاد"
                  value={formatDisplayDate(agreement.dateOfBirth)}
                  mono
                />
              </div>
            </div>

            {/* Original contract notes strip */}
            <div className="mt-auto rounded-[4px] border border-slate-200 bg-[#F8FAFC] px-4 py-3 grid grid-cols-2 gap-4 text-[8.5px] leading-relaxed text-[#0D2538]">
              <ul className="list-disc pl-4 space-y-0.5 m-0">
                <li>Adhere to the legal speed limit.</li>
                <li>The vehicle must be kept in good condition, both inside and out.</li>
                <li>Adhere to the specified time frame.</li>
                <li>Smoking is prohibited.</li>
                <li>Comply with additional terms listed on page 4.</li>
                <li>Failure to comply results in a financial penalty starting from 20 Omani Rials.</li>
              </ul>
              <ul className="contract-ar list-disc pr-4 space-y-0.5 m-0 text-right">
                <li>الالتزام بالسرعة القانونية.</li>
                <li>المحافظة على المركبة من الداخل والخارج.</li>
                <li>الالتزام بالوقت المحدد.</li>
                <li>عدم التدخين.</li>
                <li>الالتزام بالشروط الأخرى خلف العقد.</li>
                <li>الإخلال بأي شرط يؤدي إلى غرامة مالية تبدأ من ٢٠ ريال عماني.</li>
              </ul>
            </div>
          </div>
          <ContractFooter pageNum={1} />
        </div>
      )}

      {/* PAGE 2: Car Details, Rate Applicable, Rent Period, Condition Before & After */}
      {shouldShow(2) && (
        <div ref={setRef(1)} className={pageClass} style={pageStyle}>
          <ContractHeader />
          <div className="px-7 pt-6 pb-4 flex-1 flex flex-col gap-5 overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-[20px] font-bold text-[#0D2538] leading-tight">
                  Car Details &amp; Rent Period
                </h2>
                <p className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  No. {agreement.agreementNumber || '0000'}
                </p>
              </div>
              <div className="contract-ar text-right">
                <h2 className="text-[20px] font-bold text-[#0D2538] leading-tight">
                  بيانات السيارة ومدة التأجير
                </h2>
                <p className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  رقم: {agreement.agreementNumber || '0000'}
                </p>
              </div>
            </div>

            {/* Car details */}
            <div>
              <SectionBar en="Car Details" ar="بيانات السيارة" />
              <div className="grid grid-cols-3 gap-x-3 gap-y-2.5">
                <FieldBox en="Type of vehicle" ar="نوع السيارة" value={agreement.typeOfVehicle} />
                <FieldBox en="Plate number" ar="رقم اللوحة" value={agreement.plateNumber} mono />
                <FieldBox en="Colour of vehicle" ar="لون السيارة" value={agreement.colour} />
              </div>
              <div className="grid grid-cols-3 gap-x-6 gap-y-2.5 mt-3.5 px-0.5">
                <CheckMark checked={agreement.insuranceFullCover} en="Full Cover" ar="التغطية الشاملة" />
                <CheckMark checked={agreement.insuranceThirdParty} en="3rd Party" ar="طرف ثالث" />
                <CheckMark checked={agreement.insuranceFull} en="Full insurance" ar="تأمين شامل" />
                <CheckMark checked={agreement.zoneOman} en="Oman" ar="داخل سلطنة عمان" />
                <CheckMark checked={agreement.zoneUAE} en="U.A.E." ar="الإمارات العربية المتحدة" />
                <div className="text-[9px] text-slate-500 flex items-center justify-end font-mono tabular-nums">
                  {agreement.vehicleClass === '4wd' ? '75 Bz/km (4WD)' : '50 Bz/km (Salon)'}
                </div>
              </div>
            </div>

            {/* Rate Applicable */}
            <div>
              <SectionBar en="Rate Applicable" ar="سعر الإيجار" />
              <div className="grid grid-cols-3 gap-x-3">
                <div>
                  <FieldBox en="Per Day (O.R.)" ar="السعر اليومي" value={agreement.perDayOmr} mono />
                  <p className="text-[8.5px] text-slate-500 mt-1 text-center">
                    Includes 200 km · يشمل ٢٠٠ كيلو متر
                  </p>
                </div>
                <div>
                  <FieldBox en="Per Week (O.R.)" ar="السعر الأسبوعي" value={agreement.perWeekOmr} mono />
                  <p className="text-[8.5px] text-slate-500 mt-1 text-center">
                    Includes 1400 km · يشمل ١٤٠٠ كيلو متر
                  </p>
                </div>
                <div>
                  <FieldBox en="Per Month (O.R.)" ar="السعر الشهري" value={agreement.perMonthOmr} mono />
                  <p className="text-[8.5px] text-slate-500 mt-1 text-center">
                    Includes 4000 km · يشمل ٤٠٠٠ كيلو متر
                  </p>
                </div>
              </div>
            </div>

            {/* Rent Period */}
            <div>
              <SectionBar en="Rent Period" ar="مدة التأجير" />
              <div className="grid grid-cols-3 gap-x-3 gap-y-2.5">
                <FieldBox en="From" ar="من" value={formatDisplayDate(agreement.fromDate)} mono />
                <FieldBox en="To" ar="إلى" value={formatDisplayDate(agreement.toDate)} mono />
                <FieldBox en="Total Days" ar="عدد الأيام" value={totals.totalDays || ''} mono />

                <FieldBox en="Date Out" ar="تاريخ المغادرة" value={formatDisplayDate(agreement.dateOut)} mono />
                <FieldBox
                  en="Time Out (AM/PM)"
                  ar="وقت المغادرة"
                  value={agreement.timeOut ? `${agreement.timeOut} ${agreement.timeOutMeridiem}` : ''}
                  mono
                />
                <FieldBox en="Milage Out" ar="كيلو متر عند المغادرة" value={agreement.mileageOut} mono />

                <FieldBox
                  en="Date Of Return"
                  ar="تاريخ العودة"
                  value={formatDisplayDate(agreement.dateOfReturn)}
                  mono
                />
                <FieldBox
                  en="Time Of Return (AM/PM)"
                  ar="وقت العودة"
                  value={agreement.timeOfReturn ? `${agreement.timeOfReturn} ${agreement.timeReturnMeridiem}` : ''}
                  mono
                />
                <FieldBox
                  en="Milage Of Return"
                  ar="كيلو متر عند العودة"
                  value={agreement.mileageReturn}
                  mono
                />
              </div>

              <div className="grid grid-cols-4 gap-x-3 mt-3">
                <FieldBox
                  en="Total KM Driven"
                  ar="إجمالي المسافة المقطوعة"
                  value={totals.totalKm > 0 ? totals.totalKm : ''}
                  mono
                />
                <FieldBox en="Free KM" ar="كيلو مترات مجانية" value={totals.freeKm} mono />
                <FieldBox
                  en="Excess KM"
                  ar="كيلو مترات زائدة"
                  value={totals.excessKm > 0 ? totals.excessKm : ''}
                  mono
                />
                <FieldBox
                  en="Chargeable KM"
                  ar="كيلو مترات مستحقة"
                  value={totals.billableKm > 0 ? totals.billableKm : ''}
                  mono
                />
              </div>
            </div>

            {/* Condition before & after */}
            <div>
              <SectionBar en="Condition Before & After" ar="حالة المركبة قبل وبعد" />
              <div className="grid grid-cols-2 gap-x-8 gap-y-2.5 px-0.5">
                <CheckMark checked={agreement.conditionBefore === 'clean'} en="Before: Clean" ar="قبل: نظيفة" />
                <CheckMark checked={agreement.conditionBefore === 'not_clean'} en="Before: Not Clean" ar="قبل: غير نظيفة" />
                <CheckMark checked={agreement.conditionAfter === 'clean'} en="After: Clean" ar="بعد: نظيفة" />
                <CheckMark checked={agreement.conditionAfter === 'not_clean'} en="After: Not Clean" ar="بعد: غير نظيفة" />
              </div>
            </div>

            <div className="mt-auto pt-2 border-t border-slate-200 flex items-center justify-between text-[9px] text-[#0D2538]">
              <span>Non-renewal of the contract term: fine of 25 rials per day.</span>
              <span className="contract-ar">عدم تجديد مدة العقد هناك غرامة بقيمة ٢٥ ريال لكل يوم.</span>
            </div>
          </div>
          <ContractFooter pageNum={2} />
        </div>
      )}

      {/* PAGE 3: Damage Diagram, Rate Table (R.O./Bzs), Acknowledgement & Signatures */}
      {shouldShow(3) && (
        <div ref={setRef(2)} className={pageClass} style={pageStyle}>
          <ContractHeader />
          <div className="px-7 pt-3.5 pb-2.5 flex-1 flex flex-col gap-2.5 overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 pb-1.5">
              <div>
                <h2 className="text-[18px] font-bold text-[#0D2538] leading-tight">
                  Inspection, Rate &amp; Signatures
                </h2>
                <p className="text-[9.5px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  No. {agreement.agreementNumber || '0000'}
                </p>
              </div>
              <div className="contract-ar text-right">
                <h2 className="text-[18px] font-bold text-[#0D2538] leading-tight">
                  الفحص والقيمة والتوقيعات
                </h2>
                <p className="text-[9.5px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  رقم: {agreement.agreementNumber || '0000'}
                </p>
              </div>
            </div>

            {/* Vehicle damage diagram (constrained so all Page 3 sections and signatures fit comfortably) */}
            <div>
              <SectionBar en="Vehicle Damage Diagram" ar="رسم توضيحي لحالة المركبة" compact />
              <div className="border border-slate-300 rounded-[3px] p-1.5 bg-white max-w-[380px] mx-auto">
                <VehicleDamageDiagram markers={agreement.damageMarkers} compact />
              </div>
            </div>

            {/* Rate / Charges (R.O. / Bzs) */}
            <div>
              <SectionBar en="Rate (R.O. / Bzs)" ar="قيمة (ريال / بيسة)" compact />
              <div className="grid grid-cols-3 gap-x-3 gap-y-1.5">
                <FieldBox
                  en="Net Rcvd"
                  ar="المبلغ المستلم"
                  value={totals.netReceivedOmr > 0 ? formatOmr(totals.netReceivedOmr) : ''}
                  mono
                  compact
                />
                <FieldBox
                  en="Excess km"
                  ar="زيادة الكيلو"
                  value={totals.excessChargeOmr > 0 ? formatOmr(totals.excessChargeOmr) : ''}
                  mono
                  compact
                />
                <FieldBox
                  en="Petrol"
                  ar="بترول"
                  value={totals.petrolOmr > 0 ? formatOmr(totals.petrolOmr) : ''}
                  mono
                  compact
                />
                <FieldBox
                  en="Washing"
                  ar="غسيل"
                  value={totals.washingOmr > 0 ? formatOmr(totals.washingOmr) : ''}
                  mono
                  compact
                />
                <FieldBox
                  en="Insurance"
                  ar="التأمين"
                  value={totals.insuranceOmr > 0 ? formatOmr(totals.insuranceOmr) : ''}
                  mono
                  compact
                />
                <FieldBox
                  en="Penalty"
                  ar="غرامة"
                  value={totals.penaltyOmr > 0 ? formatOmr(totals.penaltyOmr) : ''}
                  mono
                  compact
                />
                <FieldBox en="Balance" ar="المتبقي" value={formatOmr(totals.balanceOmr)} mono compact />
                <div className="col-span-2">
                  <div className="flex items-baseline justify-between gap-2 mb-0.5">
                    <span className="text-[8.5px] font-bold text-[#0D2538]">Total</span>
                    <span className="contract-ar text-[8.5px] font-bold text-[#0D2538]">المجموع</span>
                  </div>
                  <div className="w-full min-h-[24px] rounded-[3px] border border-[#0B6E5F] bg-[#E6F2F0] px-3 flex items-center justify-end font-mono tabular-nums text-[12px] font-bold text-[#0B6E5F]">
                    {formatOmr(totals.grandTotalOmr)} OMR
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between text-[8px] text-slate-600 mt-1">
                <span>50 Bz kilo for the salon and 75 Bz for all-wheel drive.</span>
                <span className="contract-ar">ويحسب ٥٠ بيسة لكل كيلو زائد للصالون و٧٥ بيسة للدفع الرباعي.</span>
              </div>
            </div>

            {/* Acknowledgement & Signatures */}
            <div>
              <SectionBar en="Acknowledgement & Signatures" ar="الإقرار والتوقيعات" compact />
              <div className="text-[8.5px] text-[#0D2538] leading-snug mb-1.5 flex items-center justify-between gap-3">
                <span>
                  I hereby certify to have read and understood the front and back of the agreement and agree to all of it.
                </span>
                <span className="contract-ar text-right shrink-0">
                  أقر بأني قرأت الشروط والبنود أمام وخلف العقد وموافق عليها.
                </span>
              </div>

              <div className="grid grid-cols-3 gap-x-3 gap-y-2">
                <FieldBox
                  en="Name"
                  ar="الأسم"
                  value={agreement.hirerName || agreement.renterName}
                  compact
                />
                <FieldBox
                  en="Date (Handover)"
                  ar="التاريخ (التسليم)"
                  value={formatDisplayDate(agreement.inChargeHandoverDate)}
                  mono
                  compact
                />
                <FieldBox
                  en="Date (Receipt)"
                  ar="التاريخ (الاستلام)"
                  value={formatDisplayDate(agreement.inChargeReceiptDate)}
                  mono
                  compact
                />

                {[
                  {
                    key: 'hirer_signature',
                    en: 'Signature of Hirer',
                    ar: 'توقيع المستأجر',
                    src: agreement.hirerSignature,
                  },
                  {
                    key: 'handover_signature',
                    en: 'Rent Incharge (Handover)',
                    ar: 'توقيع المسؤول عند التسليم',
                    src: agreement.inChargeHandoverSignature,
                  },
                  {
                    key: 'receipt_signature',
                    en: 'Rent Signature (Receipt)',
                    ar: 'توقيع المسؤول عند الاستلام',
                    src: agreement.inChargeReceiptSignature,
                  },
                ].map((sig) => (
                  <div key={sig.key}>
                    <div className="flex items-baseline justify-between gap-1 mb-0.5">
                      <span className="text-[8.5px] font-semibold text-[#0D2538] truncate">{sig.en}</span>
                      <span className="contract-ar text-[8.5px] text-slate-600 shrink-0">{sig.ar}</span>
                    </div>
                    <div className="h-[84px] rounded-[3px] border border-slate-300 bg-white flex items-center justify-center p-1.5 overflow-hidden">
                      <ProtectedImage
                        src={sig.src || ''}
                        alt={sig.en}
                        dataSigKind={sig.key}
                        className="max-h-full max-w-full object-contain"
                        compact
                        emptyFallback={<span className="text-[8.5px] text-slate-400">Signature</span>}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Voluntary ID retention + Month rule from scan */}
            <div className="mt-auto pt-2 border-t border-slate-200 space-y-1 text-[8.5px] text-[#0D2538] leading-snug">
              <div className="flex items-center justify-between gap-2">
                <span>
                  I had left my (
                  {agreement.leftDocumentOption === 'id_card'
                    ? '✓ identity card'
                    : agreement.leftDocumentOption === 'passport'
                      ? '✓ passport'
                      : 'identity card / passport'}
                  ) on my own option.
                </span>
                <span className="contract-ar">
                  أقر أنا مستأجر هذه السيارة بأنني تركت (بطاقتي الشخصية / جواز سفري) بإرادتي وليس رغماً عني للمؤجر.
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Rent For Month, That is 30 Days Only.</span>
                <span className="contract-ar">الإيجار لمدة شهر يعني ٣٠ يوم فقط.</span>
              </div>
            </div>
          </div>
          <ContractFooter pageNum={3} />
        </div>
      )}

      {/* PAGE 4: Full Bilingual Terms & Conditions (34 EN / 33 AR) */}
      {shouldShow(4) && (
        <div ref={setRef(3)} className={pageClass} style={pageStyle}>
          <ContractHeader />
          <div className="px-7 pt-4 pb-2 flex-1 flex flex-col overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 pb-2 mb-2.5">
              <div>
                <h2 className="text-[18px] font-bold text-[#0D2538] leading-tight">
                  Contract Agreement &amp; Rent Terms
                </h2>
                <p className="text-[9px] text-slate-500 mt-0.5">
                  Official bilingual terms &amp; conditions
                </p>
              </div>
              <div className="contract-ar text-right">
                <h2 className="text-[18px] font-bold text-[#0D2538] leading-tight">شروط التأجير</h2>
                <p className="text-[9px] text-slate-500 mt-0.5">الأحكام والشروط الرسمية للعقد</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 flex-1 overflow-hidden">
              <div className="space-y-[3.2px] text-[6.75px] leading-[1.32] text-[#0D2538] pr-2 border-r border-slate-200">
                <div className="text-[8.5px] font-bold text-[#0B6E5F] mb-1">
                  Contract Agreement &amp; Rent Terms
                </div>
                {ENGLISH_TERMS.map((clause, idx) => (
                  <p key={idx} className="m-0">
                    {clause}
                  </p>
                ))}
              </div>

              <div className="contract-ar space-y-[3.6px] text-[7.1px] leading-[1.42] text-[#0D2538] text-right">
                <div className="text-[9px] font-bold text-[#0B6E5F] mb-1">شروط التأجير</div>
                {ARABIC_TERMS.map((clause, idx) => (
                  <p key={idx} className="m-0">
                    {clause}
                  </p>
                ))}
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-slate-200 flex items-center justify-between text-[8px] text-slate-500">
              <span>
                Hirer: <strong className="text-[#0D2538]">{agreement.hirerName || agreement.renterName || '—'}</strong>
              </span>
              <span className="font-mono tabular-nums">
                No. {agreement.agreementNumber || '0000'}
              </span>
            </div>
          </div>
          <ContractFooter pageNum={4} note="BM Car Rental  |  Official Terms & Conditions" />
        </div>
      )}
    </div>
  );
}
