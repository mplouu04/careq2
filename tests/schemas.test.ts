/**
 * Zod schema validation tests — no DB required.
 */
import { describe, it, expect } from "vitest";
import {
  BookAppointmentSchema,
  CancelAppointmentSchema,
  StaffUpdateAppointmentSchema,
} from "../lib/schemas/appointment";
import { CheckinBodySchema } from "../lib/schemas/checkin";
import {
  RegisterPatientSchema,
  PatientVerifySchema,
  GuestPatientDetailsSchema,
  parseGuestPatientFieldErrors,
} from "../lib/schemas/patient";
import { QueueActionSchema } from "../lib/schemas/queue";
import { StaffActionSchema } from "../lib/schemas/admin";

const validGuest = {
  firstName: "Juan",
  lastName: "Dela Cruz",
  dob: "1990-01-15",
  gender: "male",
  address: "123 Manila Street",
  phone: "09171234567",
  email: "juan@example.com",
  emailProofToken: "550e8400-e29b-41d4-a716-446655440000",
  consent: true,
};

describe("BookAppointmentSchema", () => {
  const base = {
    preferredDoctor: "550e8400-e29b-41d4-a716-446655440000",
    appointmentType: 1,
    appointmentDate: "2026-06-10",
    appointmentTime: "09:00",
    termsAgreement: true,
  };

  it("rejects booking with patient_id alone (requires verifyToken)", () => {
    const result = BookAppointmentSchema.safeParse({
      ...base,
      patient_id: 42,
    });
    expect(result.success).toBe(false);
  });

  it("accepts booking with verifyToken for returning patient", () => {
    const result = BookAppointmentSchema.safeParse({
      ...base,
      verifyToken: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(result.success).toBe(true);
  });

  it("requires guest fields when verifyToken is absent", () => {
    const result = BookAppointmentSchema.safeParse(base);
    expect(result.success).toBe(false);
  });

  it("accepts full guest booking", () => {
    const result = BookAppointmentSchema.safeParse({
      ...base,
      ...validGuest,
    });
    expect(result.success).toBe(true);
  });

  it("rejects numeric guest names", () => {
    const result = BookAppointmentSchema.safeParse({
      ...base,
      ...validGuest,
      firstName: "938571",
      lastName: "41245142",
    });
    expect(result.success).toBe(false);
  });

  it("rejects guest booking without email", () => {
    const guestWithoutEmail = { ...validGuest, email: undefined };
    const result = BookAppointmentSchema.safeParse({
      ...base,
      ...guestWithoutEmail,
    });
    expect(result.success).toBe(false);
  });

  it("rejects guest booking without emailProofToken", () => {
    const guestWithoutProof = { ...validGuest, emailProofToken: undefined };
    const result = BookAppointmentSchema.safeParse({
      ...base,
      ...guestWithoutProof,
    });
    expect(result.success).toBe(false);
  });
});

describe("CancelAppointmentSchema", () => {
  it("requires action cancel with reference and phone", () => {
    expect(
      CancelAppointmentSchema.safeParse({
        action: "cancel",
        reference: "APT20260610001",
        phone: "09171234567",
      }).success
    ).toBe(true);
  });
});

describe("StaffUpdateAppointmentSchema", () => {
  it("accepts valid staff update", () => {
    expect(
      StaffUpdateAppointmentSchema.safeParse({
        action: "staff_update",
        checkinId: 1,
        status: "confirm",
      }).success
    ).toBe(true);
  });
});

describe("RegisterPatientSchema", () => {
  const validRegister = {
    firstName: "Maria",
    lastName: "Santos",
    dob: "1985-03-20",
    gender: "female",
    phone: "09171234567",
    address: "Quezon City",
    email: "maria@example.com",
    emailProofToken: "550e8400-e29b-41d4-a716-446655440000",
    consent: true,
  };

  it("accepts valid registration", () => {
    expect(RegisterPatientSchema.safeParse(validRegister).success).toBe(true);
  });

  it("accepts names with hyphen and apostrophe", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        firstName: "Anne-Marie",
        lastName: "O'Brien",
        address: "123 Quezon City Ave",
      }).success
    ).toBe(true);
  });

  it("rejects invalid DOB format", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        dob: "03/20/1985",
      }).success
    ).toBe(false);
  });

  it("rejects numeric names", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        firstName: "938571",
      }).success
    ).toBe(false);
  });

  it("rejects future DOB", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        dob: "3000-05-02",
      }).success
    ).toBe(false);
  });

  it("rejects under-18 DOB", () => {
    const under18 = new Date();
    under18.setFullYear(under18.getFullYear() - 10);
    const ymd = under18.toISOString().slice(0, 10);
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        dob: ymd,
      }).success
    ).toBe(false);
  });

  it("rejects short numeric address", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        address: "41421",
      }).success
    ).toBe(false);
  });

  it("rejects phone not starting with 09", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        phone: "08171234567",
      }).success
    ).toBe(false);
  });

  it("rejects invalid email", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        email: "not-an-email",
      }).success
    ).toBe(false);
  });

  it("rejects missing or empty email", () => {
    expect(
      RegisterPatientSchema.safeParse({
        ...validRegister,
        email: "",
      }).success
    ).toBe(false);
    const withoutEmail = { ...validRegister, email: undefined };
    expect(RegisterPatientSchema.safeParse(withoutEmail).success).toBe(false);
  });
});

describe("GuestPatientDetailsSchema / parseGuestPatientFieldErrors", () => {
  it("returns field errors for invalid payload", () => {
    const errors = parseGuestPatientFieldErrors({
      firstName: "938571",
      lastName: "41245142",
      dob: "3000-05-02",
      gender: "male",
      address: "41421",
      phone: "09269708814",
      email: "",
      consent: true,
    });
    expect(errors.firstName).toBeTruthy();
    expect(errors.lastName).toBeTruthy();
    expect(errors.dob).toBeTruthy();
    expect(errors.address).toBeTruthy();
    expect(errors.email).toBeTruthy();
    expect(errors.phone).toBeUndefined();
  });

  it("accepts valid guest details", () => {
    expect(GuestPatientDetailsSchema.safeParse(validGuest).success).toBe(true);
  });

  it("rejects missing email on guest details", () => {
    const withoutEmail = { ...validGuest, email: undefined, emailProofToken: undefined };
    expect(GuestPatientDetailsSchema.safeParse(withoutEmail).success).toBe(false);
    expect(
      parseGuestPatientFieldErrors({ ...validGuest, email: "" }).email
    ).toBeTruthy();
  });
});

describe("CheckinBodySchema", () => {
  it("accepts appointment check-in with phone", () => {
    expect(
      CheckinBodySchema.safeParse({
        appointmentId: "APT20260610001",
        phone: "09171234567",
      }).success
    ).toBe(true);
  });

  it("rejects appointment check-in without phone", () => {
    expect(CheckinBodySchema.safeParse({ appointmentId: "APT20260610001" }).success).toBe(
      false
    );
  });

  it("accepts walk-in check-in", () => {
    expect(
      CheckinBodySchema.safeParse({
        type: "walk-in",
        verifyToken: "550e8400-e29b-41d4-a716-446655440000",
        appointmentType: 2,
        additionalinfo: "Headache",
        termsAgreement: true,
      }).success
    ).toBe(true);
  });

  it("rejects walk-in check-in without verifyToken", () => {
    expect(
      CheckinBodySchema.safeParse({
        type: "walk-in",
        patientId: 1,
        appointmentType: 2,
        additionalinfo: "Headache",
        termsAgreement: true,
      }).success
    ).toBe(false);
  });
});

describe("QueueActionSchema", () => {
  it("accepts call_next with required fields", () => {
    expect(
      QueueActionSchema.safeParse({
        action: "call_next",
        queueId: 5,
        doctorId: "550e8400-e29b-41d4-a716-446655440000",
        roomNumber: 1,
      }).success
    ).toBe(true);
  });

  it("accepts mark_no_show (legacy action name)", () => {
    expect(
      QueueActionSchema.safeParse({ action: "mark_no_show", queueId: 3 }).success
    ).toBe(true);
  });

  it("accepts mark_present and return_to_queue", () => {
    expect(
      QueueActionSchema.safeParse({ action: "mark_present", queueId: 3 }).success
    ).toBe(true);
    expect(
      QueueActionSchema.safeParse({ action: "return_to_queue", queueId: 3 }).success
    ).toBe(true);
  });

  it("accepts get_report and get_analytics", () => {
    expect(QueueActionSchema.safeParse({ action: "get_report" }).success).toBe(true);
    expect(QueueActionSchema.safeParse({ action: "get_analytics" }).success).toBe(true);
  });
});

describe("StaffActionSchema", () => {
  it("accepts staff register", () => {
    expect(
      StaffActionSchema.safeParse({
        action: "register",
        firstName: "Ana",
        lastName: "Reyes",
        email: "ana@clinic.test",
        password: "securepass",
        role: "nurse",
      }).success
    ).toBe(true);
  });
});

describe("PatientVerifySchema", () => {
  it("accepts valid dob and 7-digit phoneLast7", () => {
    expect(
      PatientVerifySchema.safeParse({
        dob: "1990-01-15",
        phoneLast7: "1234567",
      }).success
    ).toBe(true);
  });

  it("rejects invalid dob format", () => {
    expect(
      PatientVerifySchema.safeParse({
        dob: "01-15-1990",
        phoneLast7: "1234567",
      }).success
    ).toBe(false);
  });

  it("rejects phoneLast7 with fewer than 7 digits", () => {
    expect(
      PatientVerifySchema.safeParse({
        dob: "1990-01-15",
        phoneLast7: "123456",
      }).success
    ).toBe(false);
  });

  it("accepts a full 11-digit Philippine number and extracts last 7", () => {
    const result = PatientVerifySchema.safeParse({
      dob: "1990-01-15",
      phoneLast7: "09170950299",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phoneLast7).toBe("0950299");
    }
  });

  it("accepts an 8-digit input and normalizes to last 7", () => {
    const result = PatientVerifySchema.safeParse({
      dob: "1990-01-15",
      phoneLast7: "12345678",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phoneLast7).toBe("2345678");
    }
  });
});

describe("maskPatientName", () => {
  it("masks to initials format", async () => {
    const { maskPatientName } = await import("../lib/services/patient.service");
    expect(maskPatientName("Juan", "Dela Cruz")).toBe("J. D***");
  });
});

describe("mapPublicVerification", () => {
  it("omits phone, dob, gender, and address from public responses", async () => {
    const { mapPublicVerification } = await import("../lib/services/patient.service");
    const row = {
      id: 42,
      public_id: "550e8400-e29b-41d4-a716-446655440042",
      first_name: "John",
      last_name: "Doe",
      date_of_birth: "1990-01-01",
      phone: "639171234567",
      gender: "male",
      address: "123 Main St",
      created_at: "2024-01-01T00:00:00Z",
    };
    const result = mapPublicVerification(row);
    expect(result).toEqual({
      publicId: "550e8400-e29b-41d4-a716-446655440042",
      first_name: "John",
      last_name: "Doe",
      firstName: "John",
    });
    expect(result).not.toHaveProperty("phone");
    expect(result).not.toHaveProperty("dob");
    expect(result).not.toHaveProperty("gender");
    expect(result).not.toHaveProperty("address");
  });

  it("includes verifyToken when provided", async () => {
    const { mapPublicVerification } = await import("../lib/services/patient.service");
    const row = {
      id: 1,
      public_id: "550e8400-e29b-41d4-a716-446655440001",
      first_name: "Jane",
      last_name: "Smith",
      date_of_birth: "1985-05-05",
      phone: "639171234567",
      gender: "female",
      address: "456 Oak Ave",
      created_at: "2024-01-01T00:00:00Z",
    };
    expect(mapPublicVerification(row, "token-uuid")).toEqual({
      publicId: "550e8400-e29b-41d4-a716-446655440001",
      first_name: "Jane",
      last_name: "Smith",
      firstName: "Jane",
      verifyToken: "token-uuid",
    });
  });
});
