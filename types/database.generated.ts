export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      appointments: {
        Row: {
          arrived_at: string | null
          auto_confirmed: boolean
          booked_at: string
          booked_by_staff_id: string | null
          cancel_note: string | null
          cancelled_at: string | null
          capacity_slot_id: string
          confirmation_note: string | null
          created_at: string
          follow_up_from_doctor_staff_id: string | null
          id: string
          idempotency_key: string | null
          patient_id: string
          preferred_doctor_staff_id: string | null
          replaces_appointment_id: string | null
          service_id: string
          status: Database["public"]["Enums"]["appointment_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arrived_at?: string | null
          auto_confirmed?: boolean
          booked_at?: string
          booked_by_staff_id?: string | null
          cancel_note?: string | null
          cancelled_at?: string | null
          capacity_slot_id: string
          confirmation_note?: string | null
          created_at?: string
          follow_up_from_doctor_staff_id?: string | null
          id?: string
          idempotency_key?: string | null
          patient_id: string
          preferred_doctor_staff_id?: string | null
          replaces_appointment_id?: string | null
          service_id: string
          status?: Database["public"]["Enums"]["appointment_status"]
          updated_at?: string
        }
        Update: {
          arrived_at?: string | null
          auto_confirmed?: boolean
          booked_at?: string
          booked_by_staff_id?: string | null
          cancel_note?: string | null
          cancelled_at?: string | null
          capacity_slot_id?: string
          confirmation_note?: string | null
          created_at?: string
          follow_up_from_doctor_staff_id?: string | null
          id?: string
          idempotency_key?: string | null
          patient_id?: string
          preferred_doctor_staff_id?: string | null
          replaces_appointment_id?: string | null
          service_id?: string
          status?: Database["public"]["Enums"]["appointment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_booked_by_staff_id_fkey"
            columns: ["booked_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_capacity_slot_id_fkey"
            columns: ["capacity_slot_id"]
            referencedRelation: "clinic_capacity_slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_follow_up_from_doctor_staff_id_fkey"
            columns: ["follow_up_from_doctor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_patient_id_fkey"
            columns: ["patient_id"]
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_preferred_doctor_staff_id_fkey"
            columns: ["preferred_doctor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_replaces_appointment_id_fkey"
            columns: ["replaces_appointment_id"]
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_service_id_fkey"
            columns: ["service_id"]
            referencedRelation: "clinic_services"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_events: {
        Row: {
          action: string
          actor_staff_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          entity_id: string | null
          entity_table: string
          id: number
          ip_address: unknown
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_staff_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_table: string
          id?: number
          ip_address?: unknown
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_staff_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_table?: string
          id?: number
          ip_address?: unknown
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_actor_staff_id_fkey"
            columns: ["actor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      clinic_booking_settings: {
        Row: {
          auto_confirm_ordinary: boolean
          clinic_address: string | null
          clinic_email: string | null
          clinic_logo_path: string | null
          clinic_name: string | null
          clinic_phone: string | null
          id: number
          max_advance_days: number
          min_lead_minutes: number
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_confirm_ordinary?: boolean
          clinic_address?: string | null
          clinic_email?: string | null
          clinic_logo_path?: string | null
          clinic_name?: string | null
          clinic_phone?: string | null
          id?: number
          max_advance_days?: number
          min_lead_minutes?: number
          timezone?: string
          updated_at?: string
        }
        Update: {
          auto_confirm_ordinary?: boolean
          clinic_address?: string | null
          clinic_email?: string | null
          clinic_logo_path?: string | null
          clinic_name?: string | null
          clinic_phone?: string | null
          id?: number
          max_advance_days?: number
          min_lead_minutes?: number
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      clinic_capacity_slots: {
        Row: {
          capacity_reserved: number
          capacity_total: number
          created_at: string
          id: string
          service_id: string
          slot_ends_at: string
          slot_starts_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          capacity_reserved?: number
          capacity_total: number
          created_at?: string
          id?: string
          service_id: string
          slot_ends_at: string
          slot_starts_at: string
          updated_at?: string
        }
        Update: {
          capacity_reserved?: number
          capacity_total?: number
          created_at?: string
          id?: string
          service_id?: string
          slot_ends_at?: string
          slot_starts_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinic_capacity_slots_service_id_fkey"
            columns: ["service_id"]
            referencedRelation: "clinic_services"
            referencedColumns: ["id"]
          },
        ]
      }
      clinic_operating_hours: {
        Row: {
          closes_local: string
          is_closed: boolean
          opens_local: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          closes_local: string
          is_closed?: boolean
          opens_local: string
          weekday: number
        }
        Update: {
          closes_local?: string
          is_closed?: boolean
          opens_local?: string
          weekday?: number
        }
        Relationships: []
      }
      clinic_services: {
        Row: {
          code: string
          created_at: string
          default_duration_minutes: number
          id: string
          is_active: boolean
          name: string
          requires_doctor: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          default_duration_minutes: number
          id?: string
          is_active?: boolean
          name: string
          requires_doctor?: boolean
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          default_duration_minutes?: number
          id?: string
          is_active?: boolean
          name?: string
          requires_doctor?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      display_screen_sessions: {
        Row: {
          created_by_staff_id: string
          expires_at: string
          id: string
          paired_at: string | null
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_by_staff_id: string
          expires_at?: string
          id?: string
          paired_at?: string | null
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          created_by_staff_id?: string
          expires_at?: string
          id?: string
          paired_at?: string | null
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "display_screen_sessions_created_by_staff_id_fkey"
            columns: ["created_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      doctor_availability: {
        Row: {
          capacity_override: number | null
          created_at: string
          doctor_staff_id: string
          ends_at: string
          id: string
          is_active: boolean
          room_id: string | null
          service_id: string | null
          starts_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          capacity_override?: number | null
          created_at?: string
          doctor_staff_id: string
          ends_at: string
          id?: string
          is_active?: boolean
          room_id?: string | null
          service_id?: string | null
          starts_at: string
          updated_at?: string
        }
        Update: {
          capacity_override?: number | null
          created_at?: string
          doctor_staff_id?: string
          ends_at?: string
          id?: string
          is_active?: boolean
          room_id?: string | null
          service_id?: string | null
          starts_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "doctor_availability_doctor_staff_id_fkey"
            columns: ["doctor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doctor_availability_room_id_fkey"
            columns: ["room_id"]
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doctor_availability_service_id_fkey"
            columns: ["service_id"]
            referencedRelation: "clinic_services"
            referencedColumns: ["id"]
          },
        ]
      }
      doctor_unavailable_periods: {
        Row: {
          created_at: string
          doctor_staff_id: string
          ends_at: string
          id: string
          reason: string | null
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          doctor_staff_id: string
          ends_at: string
          id?: string
          reason?: string | null
          starts_at: string
        }
        Update: {
          created_at?: string
          doctor_staff_id?: string
          ends_at?: string
          id?: string
          reason?: string | null
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "doctor_unavailable_periods_doctor_staff_id_fkey"
            columns: ["doctor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nursing_assessments: {
        Row: {
          allergies_status: string
          allergies_text: string | null
          bmi: number | null
          bp_diastolic_mmhg: number | null
          bp_systolic_mmhg: number | null
          chief_complaint: string | null
          completed_at: string | null
          completed_by_staff_id: string | null
          completed_snapshot: Json | null
          correction_count: number
          created_at: string
          created_by_staff_id: string
          heart_rate_bpm: number | null
          height_cm: number | null
          id: string
          last_corrected_at: string | null
          last_corrected_by_staff_id: string | null
          observations: string | null
          respiratory_rate_per_min: number | null
          spo2_percent: number | null
          status: string
          temperature_c: number | null
          updated_at: string
          updated_by_staff_id: string
          visit_id: string
          weight_kg: number | null
          nursing_assessment_clinical_json: Json | null
        }
        ComputedFields: "nursing_assessment_clinical_json"
        Insert: {
          allergies_status?: string
          allergies_text?: string | null
          bmi?: never
          bp_diastolic_mmhg?: number | null
          bp_systolic_mmhg?: number | null
          chief_complaint?: string | null
          completed_at?: string | null
          completed_by_staff_id?: string | null
          completed_snapshot?: Json | null
          correction_count?: number
          created_at?: string
          created_by_staff_id: string
          heart_rate_bpm?: number | null
          height_cm?: number | null
          id?: string
          last_corrected_at?: string | null
          last_corrected_by_staff_id?: string | null
          observations?: string | null
          respiratory_rate_per_min?: number | null
          spo2_percent?: number | null
          status?: string
          temperature_c?: number | null
          updated_at?: string
          updated_by_staff_id: string
          visit_id: string
          weight_kg?: number | null
        }
        Update: {
          allergies_status?: string
          allergies_text?: string | null
          bmi?: never
          bp_diastolic_mmhg?: number | null
          bp_systolic_mmhg?: number | null
          chief_complaint?: string | null
          completed_at?: string | null
          completed_by_staff_id?: string | null
          completed_snapshot?: Json | null
          correction_count?: number
          created_at?: string
          created_by_staff_id?: string
          heart_rate_bpm?: number | null
          height_cm?: number | null
          id?: string
          last_corrected_at?: string | null
          last_corrected_by_staff_id?: string | null
          observations?: string | null
          respiratory_rate_per_min?: number | null
          spo2_percent?: number | null
          status?: string
          temperature_c?: number | null
          updated_at?: string
          updated_by_staff_id?: string
          visit_id?: string
          weight_kg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nursing_assessments_completed_by_staff_id_fkey"
            columns: ["completed_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nursing_assessments_created_by_staff_id_fkey"
            columns: ["created_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nursing_assessments_last_corrected_by_staff_id_fkey"
            columns: ["last_corrected_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nursing_assessments_updated_by_staff_id_fkey"
            columns: ["updated_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nursing_assessments_visit_id_fkey"
            columns: ["visit_id"]
            referencedRelation: "visits"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_arrival_signals: {
        Row: {
          appointment_id: string | null
          consumed_at: string | null
          created_at: string
          id: string
          note: string | null
          patient_id: string
          signaled_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          appointment_id?: string | null
          consumed_at?: string | null
          created_at?: string
          id?: string
          note?: string | null
          patient_id: string
          signaled_at?: string
          source?: string
        }
        Update: {
          appointment_id?: string | null
          consumed_at?: string | null
          created_at?: string
          id?: string
          note?: string | null
          patient_id?: string
          signaled_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_arrival_signals_appointment_id_fkey"
            columns: ["appointment_id"]
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patient_arrival_signals_patient_id_fkey"
            columns: ["patient_id"]
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_email_proofs: {
        Row: {
          consumed_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          created_at?: string
          email: string
          expires_at: string
          id?: string
          token_hash: string
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          token_hash?: string
        }
        Relationships: []
      }
      patient_portal_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          patient_id: string
          revoked_at: string | null
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          patient_id: string
          revoked_at?: string | null
          token_hash: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          patient_id?: string
          revoked_at?: string | null
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_portal_sessions_patient_id_fkey"
            columns: ["patient_id"]
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_verification_sessions: {
        Row: {
          attempt_count: number
          challenge_hash: string
          channel: Database["public"]["Enums"]["verification_channel"]
          consumed_at: string | null
          created_at: string
          email: string | null
          expires_at: string
          id: string
          max_attempts: number
          patient_id: string | null
          purpose: Database["public"]["Enums"]["verification_purpose"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          challenge_hash: string
          channel: Database["public"]["Enums"]["verification_channel"]
          consumed_at?: string | null
          created_at?: string
          email?: string | null
          expires_at: string
          id?: string
          max_attempts?: number
          patient_id?: string | null
          purpose: Database["public"]["Enums"]["verification_purpose"]
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          challenge_hash?: string
          channel?: Database["public"]["Enums"]["verification_channel"]
          consumed_at?: string | null
          created_at?: string
          email?: string | null
          expires_at?: string
          id?: string
          max_attempts?: number
          patient_id?: string | null
          purpose?: Database["public"]["Enums"]["verification_purpose"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_verification_sessions_patient_id_fkey"
            columns: ["patient_id"]
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patients: {
        Row: {
          created_at: string
          date_of_birth: string
          email: string | null
          email_linked_by_staff_id: string | null
          email_verified_at: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          first_name: string
          id: string
          last_name: string
          patient_number: string
          phone_e164: string | null
          phone_last4: string | null
          sex: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_of_birth: string
          email?: string | null
          email_linked_by_staff_id?: string | null
          email_verified_at?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name: string
          id?: string
          last_name: string
          patient_number?: string
          phone_e164?: string | null
          phone_last4?: never
          sex?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          date_of_birth?: string
          email?: string | null
          email_linked_by_staff_id?: string | null
          email_verified_at?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name?: string
          id?: string
          last_name?: string
          patient_number?: string
          phone_e164?: string | null
          phone_last4?: never
          sex?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patients_email_linked_by_staff_id_fkey"
            columns: ["email_linked_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      queue_tickets: {
        Row: {
          called_at: string | null
          clinic_day: string
          completed_at: string | null
          created_at: string
          current_room_id: string | null
          id: string
          no_show_at: string | null
          sequence_no: number
          status: Database["public"]["Enums"]["queue_ticket_status"]
          ticket_code: string
          updated_at: string
          visit_id: string
        }
        ComputedFields: never
        Insert: {
          called_at?: string | null
          clinic_day: string
          completed_at?: string | null
          created_at?: string
          current_room_id?: string | null
          id?: string
          no_show_at?: string | null
          sequence_no: number
          status?: Database["public"]["Enums"]["queue_ticket_status"]
          ticket_code: string
          updated_at?: string
          visit_id: string
        }
        Update: {
          called_at?: string | null
          clinic_day?: string
          completed_at?: string | null
          created_at?: string
          current_room_id?: string | null
          id?: string
          no_show_at?: string | null
          sequence_no?: number
          status?: Database["public"]["Enums"]["queue_ticket_status"]
          ticket_code?: string
          updated_at?: string
          visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "queue_tickets_current_room_id_fkey"
            columns: ["current_room_id"]
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_tickets_visit_id_fkey"
            columns: ["visit_id"]
            referencedRelation: "visits"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          action: string
          id: number
          ip_address: string
          request_count: number | null
          window_start: string
        }
        ComputedFields: never
        Insert: {
          action: string
          id?: number
          ip_address: string
          request_count?: number | null
          window_start: string
        }
        Update: {
          action?: string
          id?: number
          ip_address?: string
          request_count?: number | null
          window_start?: string
        }
        Relationships: []
      }
      rooms: {
        Row: {
          created_at: string
          display_name: string
          id: string
          is_active: boolean
          room_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          id?: string
          is_active?: boolean
          room_code: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          is_active?: boolean
          room_code?: string
          updated_at?: string
        }
        Relationships: []
      }
      staff_profiles: {
        Row: {
          auth_user_id: string | null
          created_at: string
          email: string
          first_name: string
          id: string
          is_active: boolean
          last_name: string
          role: Database["public"]["Enums"]["staff_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          email: string
          first_name: string
          id?: string
          is_active?: boolean
          last_name: string
          role: Database["public"]["Enums"]["staff_role"]
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          email?: string
          first_name?: string
          id?: string
          is_active?: boolean
          last_name?: string
          role?: Database["public"]["Enums"]["staff_role"]
          updated_at?: string
        }
        Relationships: []
      }
      ticket_day_counters: {
        Row: {
          clinic_day: string
          last_sequence: number
        }
        ComputedFields: never
        Insert: {
          clinic_day: string
          last_sequence?: number
        }
        Update: {
          clinic_day?: string
          last_sequence?: number
        }
        Relationships: []
      }
      visits: {
        Row: {
          appointment_id: string | null
          arrived_at: string
          assessing_nurse_staff_id: string | null
          assigned_doctor_staff_id: string | null
          consulting_doctor_staff_id: string | null
          created_at: string
          id: string
          idempotency_key: string | null
          patient_id: string
          reception_confirmed_by_staff_id: string | null
          service_id: string
          status: Database["public"]["Enums"]["visit_status"]
          triage_notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          appointment_id?: string | null
          arrived_at?: string
          assessing_nurse_staff_id?: string | null
          assigned_doctor_staff_id?: string | null
          consulting_doctor_staff_id?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          patient_id: string
          reception_confirmed_by_staff_id?: string | null
          service_id: string
          status?: Database["public"]["Enums"]["visit_status"]
          triage_notes?: string | null
          updated_at?: string
        }
        Update: {
          appointment_id?: string | null
          arrived_at?: string
          assessing_nurse_staff_id?: string | null
          assigned_doctor_staff_id?: string | null
          consulting_doctor_staff_id?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          patient_id?: string
          reception_confirmed_by_staff_id?: string | null
          service_id?: string
          status?: Database["public"]["Enums"]["visit_status"]
          triage_notes?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "visits_appointment_id_fkey"
            columns: ["appointment_id"]
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_assessing_nurse_staff_id_fkey"
            columns: ["assessing_nurse_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_assigned_doctor_staff_id_fkey"
            columns: ["assigned_doctor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_consulting_doctor_staff_id_fkey"
            columns: ["consulting_doctor_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_patient_id_fkey"
            columns: ["patient_id"]
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_reception_confirmed_by_staff_id_fkey"
            columns: ["reception_confirmed_by_staff_id"]
            referencedRelation: "staff_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visits_service_id_fkey"
            columns: ["service_id"]
            referencedRelation: "clinic_services"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      public_queue_display: {
        Row: {
          called_at: string | null
          destination: string | null
          sequence_no: number | null
          status: Database["public"]["Enums"]["queue_ticket_status"] | null
          ticket_code: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      bump_patient_verification_attempt: {
        Args: { p_id: string }
        Returns: number
      }
      call_next_waiting_ticket: {
        Args: { p_room_id?: string; p_service_id?: string; p_staff_id: string }
        Returns: string
      }
      cancel_appointment_reservation: {
        Args: {
          p_actor_staff_id?: string
          p_appointment_id: string
          p_cancel_note?: string
        }
        Returns: boolean
      }
      complete_nursing_assessment: {
        Args: { p_fields: Json; p_staff_id: string; p_visit_id: string }
        Returns: string
      }
      confirm_patient_arrival: {
        Args: {
          p_appointment_id?: string
          p_assigned_doctor_staff_id?: string
          p_idempotency_key?: string
          p_patient_id: string
          p_service_id?: string
          p_staff_id: string
          p_ticket_prefix?: string
        }
        Returns: {
          out_sequence_no: number
          out_ticket_code: string
          out_ticket_id: string
          out_visit_id: string
        }[]
      }
      consume_patient_verification: {
        Args: { p_challenge_hash: string; p_id: string }
        Returns: boolean
      }
      correct_nursing_assessment: {
        Args: {
          p_fields: Json
          p_reason: string
          p_staff_id: string
          p_visit_id: string
        }
        Returns: string
      }
      create_visit_ticket: {
        Args: { p_prefix?: string; p_visit_id: string }
        Returns: {
          out_sequence_no: number
          out_ticket_code: string
          out_ticket_id: string
        }[]
      }
      current_staff_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["staff_role"]
      }
      get_nursing_assessment: {
        Args: { p_staff_id: string; p_visit_id: string }
        Returns: Json
      }
      increment_rate_limit: {
        Args: {
          p_action: string
          p_ip: string
          p_max: number
          p_window_seconds: number
        }
        Returns: boolean
      }
      is_active_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      manage_booking_inventory: {
        Args: { p_actor: string; p_change: Json }
        Returns: undefined
      }
      next_ticket_sequence: { Args: { p_clinic_day: string }; Returns: number }
      nursing_assessment_clinical_json: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["nursing_assessments"]["Row"],
            Database["public"]["Tables"]["nursing_assessments"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      nursing_assessment_lock_for_edit: {
        Args: { p_staff_id: string; p_visit_id: string }
        Returns: {
          called_at: string | null
          clinic_day: string
          completed_at: string | null
          created_at: string
          current_room_id: string | null
          id: string
          no_show_at: string | null
          sequence_no: number
          status: Database["public"]["Enums"]["queue_ticket_status"]
          ticket_code: string
          updated_at: string
          visit_id: string
        }
        SetofOptions: {
          from: "*"
          to: "queue_tickets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      nursing_assessment_staff_role: {
        Args: { p_staff_id: string }
        Returns: Database["public"]["Enums"]["staff_role"]
      }
      nursing_assessment_write_fields: {
        Args: { p_fields: Json; p_staff_id: string; p_visit_id: string }
        Returns: {
          allergies_status: string
          allergies_text: string | null
          bmi: number | null
          bp_diastolic_mmhg: number | null
          bp_systolic_mmhg: number | null
          chief_complaint: string | null
          completed_at: string | null
          completed_by_staff_id: string | null
          completed_snapshot: Json | null
          correction_count: number
          created_at: string
          created_by_staff_id: string
          heart_rate_bpm: number | null
          height_cm: number | null
          id: string
          last_corrected_at: string | null
          last_corrected_by_staff_id: string | null
          observations: string | null
          respiratory_rate_per_min: number | null
          spo2_percent: number | null
          status: string
          temperature_c: number | null
          updated_at: string
          updated_by_staff_id: string
          visit_id: string
          weight_kg: number | null
        }
        SetofOptions: {
          from: "*"
          to: "nursing_assessments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      previous_consulting_doctor: {
        Args: { p_patient_id: string }
        Returns: string
      }
      reschedule_appointment_reservation: {
        Args: {
          p_actor_staff_id?: string
          p_appointment_id: string
          p_idempotency_key?: string
          p_new_slot_id: string
          p_preferred_doctor_staff_id?: string
        }
        Returns: string
      }
      reserve_appointment_capacity: {
        Args: {
          p_auto_confirmed?: boolean
          p_booked_by_staff_id?: string
          p_confirmation_note?: string
          p_follow_up_from_doctor_staff_id?: string
          p_idempotency_key?: string
          p_patient_id: string
          p_preferred_doctor_staff_id?: string
          p_service_id: string
          p_slot_id: string
        }
        Returns: string
      }
      resolve_patient_identity: {
        Args: {
          p_birth?: string
          p_first_name?: string
          p_last_name?: string
          p_open_only?: boolean
          p_patient_number?: string
          p_phone?: string
          p_proof_hash?: string
          p_request_id?: string
          p_review_reason?: string
          p_session_hash?: string
          p_sex?: string
          p_staff_id?: string
        }
        Returns: {
          outcome: string
          patient_id: string
        }[]
      }
      save_clinic_hours: {
        Args: { p_actor: string; p_hours: Json; p_ip?: string }
        Returns: undefined
      }
      save_nursing_assessment_draft: {
        Args: { p_fields: Json; p_staff_id: string; p_visit_id: string }
        Returns: string
      }
      search_patient_identity: {
        Args: { p_query: string; p_staff_id: string }
        Returns: {
          date_of_birth: string
          first_name: string
          id: string
          last_name: string
          patient_number: string
          phone_last4: string
        }[]
      }
      transition_queue_ticket: {
        Args: {
          p_expected_status: Database["public"]["Enums"]["queue_ticket_status"]
          p_next_status: Database["public"]["Enums"]["queue_ticket_status"]
          p_room_id?: string
          p_staff_id: string
          p_ticket_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      appointment_status:
        | "pending"
        | "confirmed"
        | "cancelled"
        | "arrived"
        | "in_service"
        | "completed"
        | "no_show"
      queue_ticket_status:
        | "waiting"
        | "called"
        | "with_nurse"
        | "ready_for_doctor"
        | "with_doctor"
        | "completed"
        | "cancelled"
        | "no_show"
      staff_role: "admin" | "receptionist" | "nurse" | "doctor"
      verification_channel: "sms" | "voice" | "email"
      verification_purpose: "patient_portal" | "booking_lookup" | "visit_lookup"
      visit_status:
        | "arrived"
        | "queued"
        | "called"
        | "in_service"
        | "completed"
        | "cancelled"
        | "no_show"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      appointment_status: [
        "pending",
        "confirmed",
        "cancelled",
        "arrived",
        "in_service",
        "completed",
        "no_show",
      ],
      queue_ticket_status: [
        "waiting",
        "called",
        "with_nurse",
        "ready_for_doctor",
        "with_doctor",
        "completed",
        "cancelled",
        "no_show",
      ],
      staff_role: ["admin", "receptionist", "nurse", "doctor"],
      verification_channel: ["sms", "voice", "email"],
      verification_purpose: [
        "patient_portal",
        "booking_lookup",
        "visit_lookup",
      ],
      visit_status: [
        "arrived",
        "queued",
        "called",
        "in_service",
        "completed",
        "cancelled",
        "no_show",
      ],
    },
  },
} as const
