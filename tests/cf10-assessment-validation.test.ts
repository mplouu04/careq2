import { describe, expect, it } from "vitest";
import { notTaken, validateAssessment, type AssessmentFormValues } from "@/lib/visits/assessment-fields";

const blank: AssessmentFormValues = {
  chief_complaint: "",
  bp_systolic_mmhg: "",
  bp_diastolic_mmhg: "",
  temperature_c: "",
  heart_rate_bpm: "",
  respiratory_rate_per_min: "",
  spo2_percent: "",
  weight_kg: "",
  height_cm: "",
  allergies_status: "not_asked",
  allergies_text: "",
  observations: "",
};

describe("CF-10 assessment validation mirrors the database rules", () => {
  it("a blank draft is valid; completion needs a chief complaint", () => {
    expect(validateAssessment(blank, "draft")).toEqual({});
    expect(Object.keys(validateAssessment(blank, "complete"))).toEqual(["chief_complaint"]);
    expect(validateAssessment({ ...blank, chief_complaint: "Cough" }, "correct")).toEqual({});
  });

  it("ranges are inclusive and integer columns reject decimals", () => {
    expect(validateAssessment({ ...blank, temperature_c: "45", spo2_percent: "100", weight_kg: "0.5" }, "draft")).toEqual({});
    const e = validateAssessment({ ...blank, temperature_c: "45.1", heart_rate_bpm: "72.5", height_cm: "29" }, "draft");
    expect(Object.keys(e).sort()).toEqual(["heart_rate_bpm", "height_cm", "temperature_c"]);
    expect(e.heart_rate_bpm).toMatch(/whole number/);
  });

  it("blood pressure needs both values and systolic above diastolic", () => {
    expect(validateAssessment({ ...blank, bp_systolic_mmhg: "120" }, "draft").bp_diastolic_mmhg).toMatch(/both/);
    expect(validateAssessment({ ...blank, bp_diastolic_mmhg: "80" }, "draft").bp_systolic_mmhg).toMatch(/both/);
    expect(validateAssessment({ ...blank, bp_systolic_mmhg: "80", bp_diastolic_mmhg: "80" }, "draft").bp_systolic_mmhg).toMatch(/higher/);
    expect(validateAssessment({ ...blank, bp_systolic_mmhg: "120", bp_diastolic_mmhg: "80" }, "draft")).toEqual({});
  });

  it("reported allergies need text, on drafts too", () => {
    expect(validateAssessment({ ...blank, allergies_status: "reported" }, "draft").allergies_text).toBeTruthy();
    expect(validateAssessment({ ...blank, allergies_status: "reported", allergies_text: "Penicillin" }, "draft")).toEqual({});
  });

  it("lists blank measurements for the completion confirmation", () => {
    expect(notTaken({ ...blank, bp_systolic_mmhg: "120", bp_diastolic_mmhg: "80", temperature_c: "37" })).toEqual([
      "Heart rate",
      "Respiratory rate",
      "Oxygen saturation",
      "Weight",
      "Height",
    ]);
  });
});
