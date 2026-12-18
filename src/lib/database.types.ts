export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      academic_years: {
        Row: {
          created_at: string
          end_date: string
          id: string
          is_active: boolean
          name: string
          start_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_date: string
          id?: string
          is_active?: boolean
          name: string
          start_date: string
        }
        Update: {
          created_at?: string
          end_date?: string
          id?: string
          is_active?: boolean
          name?: string
          start_date?: string
        }
        Relationships: []
      }
      attendance: {
        Row: {
          academic_year_id: string
          attendance_date: string
          attendance_request_id: string | null
          check_in_at: string | null
          check_out_at: string | null
          class_id: string
          created_at: string
          id: string
          notes: string | null
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          attendance_date: string
          attendance_request_id?: string | null
          check_in_at?: string | null
          check_out_at?: string | null
          class_id: string
          created_at?: string
          id?: string
          notes?: string | null
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          academic_year_id?: string
          attendance_date?: string
          attendance_request_id?: string | null
          check_in_at?: string | null
          check_out_at?: string | null
          class_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          status?: Database["public"]["Enums"]["attendance_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_attendance_request_id_fkey"
            columns: ["attendance_request_id"]
            isOneToOne: false
            referencedRelation: "attendance_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_class_year_fk"
            columns: ["class_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id", "academic_year_id"]
          },
          {
            foreignKeyName: "attendance_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_events: {
        Row: {
          actor_id: string | null
          attendance_id: string
          correlation_id: string
          device_id: string | null
          event_type: Database["public"]["Enums"]["attendance_event_type"]
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          recorded_at: string
          source: Database["public"]["Enums"]["attendance_source"]
          student_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          attendance_id: string
          correlation_id?: string
          device_id?: string | null
          event_type: Database["public"]["Enums"]["attendance_event_type"]
          id?: string
          idempotency_key: string
          metadata?: NonNullable<Json>
          recorded_at?: string
          source: Database["public"]["Enums"]["attendance_source"]
          student_id: string
        }
        Update: {
          actor_id?: string | null
          attendance_id?: string
          correlation_id?: string
          device_id?: string | null
          event_type?: Database["public"]["Enums"]["attendance_event_type"]
          id?: string
          idempotency_key?: string
          metadata?: NonNullable<Json>
          recorded_at?: string
          source?: Database["public"]["Enums"]["attendance_source"]
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_event_student_fk"
            columns: ["attendance_id", "student_id"]
            isOneToOne: false
            referencedRelation: "attendance"
            referencedColumns: ["id", "student_id"]
          },
          {
            foreignKeyName: "attendance_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_requests: {
        Row: {
          attachment_path: string | null
          created_at: string
          day_part: Database["public"]["Enums"]["request_day_part"]
          end_date: string
          id: string
          partial_at: string | null
          reason: string
          request_type: Database["public"]["Enums"]["request_type"]
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          start_date: string
          status: Database["public"]["Enums"]["request_status"]
          student_id: string
          submitted_by: string
          updated_at: string
          verification_notes: string | null
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_path?: string | null
          created_at?: string
          day_part?: Database["public"]["Enums"]["request_day_part"]
          end_date: string
          id?: string
          partial_at?: string | null
          reason: string
          request_type: Database["public"]["Enums"]["request_type"]
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date: string
          status?: Database["public"]["Enums"]["request_status"]
          student_id: string
          submitted_by: string
          updated_at?: string
          verification_notes?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          attachment_path?: string | null
          created_at?: string
          day_part?: Database["public"]["Enums"]["request_day_part"]
          end_date?: string
          id?: string
          partial_at?: string | null
          reason?: string
          request_type?: Database["public"]["Enums"]["request_type"]
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date?: string
          status?: Database["public"]["Enums"]["request_status"]
          student_id?: string
          submitted_by?: string
          updated_at?: string
          verification_notes?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_requests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_requests_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_role_snapshot: Database["public"]["Enums"]["app_role"] | null
          correlation_id: string
          created_at: string
          id: string
          new_data: Json | null
          old_data: Json | null
          reason: string | null
          record_id: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role_snapshot?: Database["public"]["Enums"]["app_role"] | null
          correlation_id?: string
          created_at?: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          reason?: string | null
          record_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role_snapshot?: Database["public"]["Enums"]["app_role"] | null
          correlation_id?: string
          created_at?: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          reason?: string | null
          record_id?: string | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      classes: {
        Row: {
          academic_year_id: string
          created_at: string
          grade_level: number
          homeroom_teacher_id: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          created_at?: string
          grade_level: number
          homeroom_teacher_id?: string | null
          id?: string
          name: string
        }
        Update: {
          academic_year_id?: string
          created_at?: string
          grade_level?: number
          homeroom_teacher_id?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "classes_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classes_homeroom_teacher_id_fkey"
            columns: ["homeroom_teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      devices: {
        Row: {
          created_at: string
          device_secret_hash: string
          id: string
          is_active: boolean
          last_seen_at: string | null
          location: string | null
          name: string
          paired_at: string
          revoked_at: string | null
          revoked_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_secret_hash: string
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          location?: string | null
          name: string
          paired_at?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Update: {
          created_at?: string
          device_secret_hash?: string
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          location?: string | null
          name?: string
          paired_at?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "devices_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          is_read: boolean
          link: string | null
          metadata: Json
          read_at: string | null
          recipient_id: string
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          metadata?: Json
          read_at?: string | null
          recipient_id: string
          title: string
          type: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          metadata?: Json
          read_at?: string | null
          recipient_id?: string
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          id: string
          is_active: boolean
          must_change_password: boolean
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name: string
          id: string
          is_active?: boolean
          must_change_password?: boolean
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string
          id?: string
          is_active?: boolean
          must_change_password?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      qr_tokens: {
        Row: {
          id: string
          issued_at: string
          issued_by: string | null
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          student_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          issued_at?: string
          issued_by?: string | null
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          student_id: string
          token_hash: string
        }
        Update: {
          id?: string
          issued_at?: string
          issued_by?: string | null
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          student_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "qr_tokens_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_tokens_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_tokens_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      schedules: {
        Row: {
          check_in_end: string
          check_in_start: string
          check_out_end: string
          check_out_start: string
          class_id: string | null
          created_at: string
          day_of_week: number
          id: string
          is_active: boolean
          late_grace_minutes: number
          on_time_until: string
        }
        ComputedFields: never
        Insert: {
          check_in_end: string
          check_in_start: string
          check_out_end: string
          check_out_start: string
          class_id?: string | null
          created_at?: string
          day_of_week: number
          id?: string
          is_active?: boolean
          late_grace_minutes?: number
          on_time_until: string
        }
        Update: {
          check_in_end?: string
          check_in_start?: string
          check_out_end?: string
          check_out_start?: string
          class_id?: string | null
          created_at?: string
          day_of_week?: number
          id?: string
          is_active?: boolean
          late_grace_minutes?: number
          on_time_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedules_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      school_calendar: {
        Row: {
          calendar_date: string
          created_at: string
          created_by: string | null
          day_type: Database["public"]["Enums"]["calendar_day_type"]
          description: string
          id: string
          schedule_id: string | null
        }
        ComputedFields: never
        Insert: {
          calendar_date: string
          created_at?: string
          created_by?: string | null
          day_type: Database["public"]["Enums"]["calendar_day_type"]
          description: string
          id?: string
          schedule_id?: string | null
        }
        Update: {
          calendar_date?: string
          created_at?: string
          created_by?: string | null
          day_type?: Database["public"]["Enums"]["calendar_day_type"]
          description?: string
          id?: string
          schedule_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "school_calendar_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_calendar_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      school_settings: {
        Row: {
          allow_student_leave_request: boolean
          attendance_formula: string
          default_alpa_cutoff_time: string
          id: number
          late_arrival_request_cutoff: string
          logo_url: string | null
          policy_version: number
          require_checkout_scan: boolean
          school_address: string | null
          school_level: string
          school_name: string
          theme_color: string
          report_place: string | null
          tu_officer_name: string | null
          tu_officer_nip: string | null
          student_affairs_name: string | null
          student_affairs_nip: string | null
          principal_name: string | null
          principal_nip: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_student_leave_request?: boolean
          attendance_formula?: string
          default_alpa_cutoff_time?: string
          id?: number
          late_arrival_request_cutoff?: string
          logo_url?: string | null
          policy_version?: number
          require_checkout_scan?: boolean
          school_address?: string | null
          school_level?: string
          school_name?: string
          theme_color?: string
          report_place?: string | null
          tu_officer_name?: string | null
          tu_officer_nip?: string | null
          student_affairs_name?: string | null
          student_affairs_nip?: string | null
          principal_name?: string | null
          principal_nip?: string | null
          updated_at?: string
        }
        Update: {
          allow_student_leave_request?: boolean
          attendance_formula?: string
          default_alpa_cutoff_time?: string
          id?: number
          late_arrival_request_cutoff?: string
          logo_url?: string | null
          policy_version?: number
          require_checkout_scan?: boolean
          school_address?: string | null
          school_level?: string
          school_name?: string
          theme_color?: string
          report_place?: string | null
          tu_officer_name?: string | null
          tu_officer_nip?: string | null
          student_affairs_name?: string | null
          student_affairs_nip?: string | null
          principal_name?: string | null
          principal_nip?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      student_enrollments: {
        Row: {
          academic_year_id: string
          class_id: string
          effective_from: string
          effective_to: string | null
          enrolled_at: string
          id: string
          is_active: boolean
          student_id: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          class_id: string
          effective_from?: string
          effective_to?: string | null
          enrolled_at?: string
          id?: string
          is_active?: boolean
          student_id: string
        }
        Update: {
          academic_year_id?: string
          class_id?: string
          effective_from?: string
          effective_to?: string | null
          enrolled_at?: string
          id?: string
          is_active?: boolean
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollment_class_year_fk"
            columns: ["class_id", "academic_year_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id", "academic_year_id"]
          },
          {
            foreignKeyName: "student_enrollments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          created_at: string
          full_name: string
          gender: string | null
          id: string
          is_active: boolean
          nis: string
          nisn: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name: string
          gender?: string | null
          id?: string
          is_active?: boolean
          nis: string
          nisn?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          full_name?: string
          gender?: string | null
          id?: string
          is_active?: boolean
          nis?: string
          nisn?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "students_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      get_my_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["app_role"]
      }
      is_active_user: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_admin_or_tu: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_homeroom_student: { Args: { p_student_id: string }; Returns: boolean }
      is_homeroom_teacher_for_class: {
        Args: { p_class_id: string }
        Returns: boolean
      }
      is_own_student: { Args: { p_student_id: string }; Returns: boolean }
      rpc_academic_year_transition_preview: {
        Args: {
          p_mode?: string
          p_source_year_id: string
        }
        Returns: Json
      }
      rpc_prepare_academic_year: {
        Args: {
          p_activate?: boolean
          p_class_map?: Json
          p_end_date: string
          p_idempotency_key?: string
          p_mode?: string
          p_name: string
          p_source_year_id?: string
          p_start_date: string
          p_target_year_id?: string
        }
        Returns: Json
      }
      rpc_activate_academic_year: {
        Args: { p_academic_year_id: string; p_idempotency_key?: string }
        Returns: Json
      }
      rpc_attendance_delete_impact: {
        Args: { p_class_id?: string; p_end_date: string; p_start_date: string }
        Returns: Json
      }
      rpc_attendance_daily_report: {
        Args: {
          p_class_id?: string
          p_date: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: Json
      }
      rpc_attendance_monthly_report: {
        Args: {
          p_class_id?: string
          p_limit?: number
          p_month: string
          p_offset?: number
          p_search?: string
        }
        Returns: Json
      }
      rpc_attendance_student_recap: {
        Args: {
          p_class_id?: string
          p_end_date: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_start_date: string
        }
        Returns: Json
      }
      rpc_admin_purge_students: {
        Args: { p_actor_id: string; p_user_ids: string[] }
        Returns: Json
      }
      rpc_bootstrap_admin: { Args: { p_full_name: string }; Returns: Json }
      rpc_backup_summary: { Args: Record<string, never>; Returns: Json }
      rpc_create_backup: { Args: Record<string, never>; Returns: Json }
      rpc_restore_backup: {
        Args: {
          p_idempotency_key?: string
          p_payload: Json
          p_reason: string
        }
        Returns: Json
      }
      rpc_request_delete_impact: {
        Args: {
          p_class_id?: string
          p_end_date: string
          p_request_type?: string
          p_start_date: string
          p_status?: string
        }
        Returns: Json
      }
      rpc_reset_app_data: {
        Args: {
          p_confirmation: string
          p_idempotency_key?: string
          p_reason: string
        }
        Returns: Json
      }
      rpc_class_delete_impact: {
        Args: { p_class_id: string }
        Returns: Json
      }
      rpc_bulk_issue_qr_tokens: {
        Args: {
          p_idempotency_key?: string
          p_mode?: string
          p_student_ids?: string[]
        }
        Returns: Json
      }
      rpc_bulk_revoke_qr_tokens: {
        Args: {
          p_idempotency_key?: string
          p_reason: string
          p_token_ids: string[]
        }
        Returns: Json
      }
      rpc_verify_attendance_request: {
        Args: {
          p_idempotency_key?: string
          p_notes?: string
          p_request_id: string
        }
        Returns: Json
      }
      rpc_qr_summary: {
        Args: {
          p_class_id?: string
          p_search?: string
        }
        Returns: Json
      }
      rpc_create_class: {
        Args: {
          p_academic_year_id: string
          p_grade_level: number
          p_homeroom_teacher_id?: string
          p_idempotency_key?: string
          p_name: string
        }
        Returns: Json
      }
      rpc_create_device_pairing: {
        Args: {
          p_idempotency_key?: string
          p_location?: string
          p_name: string
          p_ttl_minutes?: number
        }
        Returns: Json
      }
      rpc_create_student: {
        Args: {
          p_academic_year_id?: string
          p_class_id?: string
          p_full_name: string
          p_gender?: string
          p_idempotency_key?: string
          p_nis: string
          p_nisn?: string
        }
        Returns: Json
      }
      rpc_deactivate_wali_kelas: {
        Args: {
          p_idempotency_key?: string
          p_profile_id: string
          p_reason: string
        }
        Returns: Json
      }
      rpc_delete_calendar_entry: {
        Args: {
          p_calendar_id: string
          p_idempotency_key?: string
          p_reason: string
        }
        Returns: Json
      }
      rpc_delete_attendance_requests_range: {
        Args: {
          p_class_id?: string
          p_confirmation: string
          p_end_date: string
          p_idempotency_key?: string
          p_reason: string
          p_request_type?: string
          p_start_date: string
          p_status?: string
        }
        Returns: Json
      }
      rpc_delete_attendance_range: {
        Args: {
          p_class_id?: string
          p_confirmation: string
          p_end_date: string
          p_idempotency_key?: string
          p_reason: string
          p_start_date: string
        }
        Returns: Json
      }
      rpc_delete_class: {
        Args: {
          p_class_id: string
          p_idempotency_key?: string
          p_reason: string
        }
        Returns: Json
      }
      rpc_delete_students: {
        Args: {
          p_idempotency_key?: string
          p_reason: string
          p_student_ids: string[]
        }
        Returns: Json
      }
      rpc_enroll_students: {
        Args: {
          p_academic_year_id: string
          p_class_id: string
          p_idempotency_key?: string
          p_student_ids: string[]
        }
        Returns: Json
      }
      rpc_generate_weekend_holidays: {
        Args: {
          p_academic_year_id: string
          p_idempotency_key?: string
          p_include_saturday?: boolean
          p_include_sunday?: boolean
        }
        Returns: Json
      }
      rpc_import_students: {
        Args: {
          p_academic_year_id?: string
          p_class_id?: string
          p_idempotency_key?: string
          p_rows: Json
        }
        Returns: Json
      }
      rpc_issue_qr_token: {
        Args: { p_idempotency_key?: string; p_student_id: string }
        Returns: Json
      }
      rpc_list_audit_logs: {
        Args: {
          p_action?: string
          p_actor_id?: string
          p_end_date?: string
          p_limit?: number
          p_offset?: number
          p_start_date?: string
        }
        Returns: Json
      }
      rpc_list_attendance_requests: {
        Args: {
          p_class_id?: string
          p_end_date?: string
          p_limit?: number
          p_offset?: number
          p_request_type?: string
          p_search?: string
          p_start_date?: string
          p_status?: string
        }
        Returns: Json
      }
      rpc_list_devices: { Args: { p_include_revoked?: boolean }; Returns: Json }
      rpc_list_qr_tokens: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_status?: string
          p_student_id?: string
        }
        Returns: Json
      }
      rpc_list_master_accounts: {
        Args: { p_search?: string }
        Returns: Json
      }
      rpc_list_staff: {
        Args: { p_roles?: Database["public"]["Enums"]["app_role"][] }
        Returns: Json
      }
      rpc_list_student_accounts: {
        Args: { p_class_id?: string; p_page?: number; p_page_size?: number; p_search?: string }
        Returns: Json
      }
      rpc_list_student_qr_status: {
        Args: {
          p_class_id?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: Json
      }
      rpc_mark_all_notifications_read: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      rpc_mark_notification_read: {
        Args: { p_notification_id: string }
        Returns: Json
      }
      rpc_mark_password_changed: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      rpc_manual_or_correct_attendance: {
        Args: {
          p_attendance_date: string
          p_check_in_at?: string
          p_check_out_at?: string
          p_idempotency_key?: string
          p_reason: string
          p_status: string
          p_student_id: string
        }
        Returns: Json
      }
      rpc_mark_daily_alpa: {
        Args: { p_now?: string; p_run_id?: string }
        Returns: Json
      }
      rpc_redeem_device_pairing: {
        Args: { p_idempotency_key?: string; p_pairing_code: string }
        Returns: Json
      }
      rpc_remove_weekend_holidays: {
        Args: { p_academic_year_id: string; p_idempotency_key?: string }
        Returns: Json
      }
      rpc_review_attendance_request: {
        Args: {
          p_decision: string
          p_idempotency_key?: string
          p_request_id: string
          p_review_notes?: string
        }
        Returns: Json
      }
      rpc_revoke_device: {
        Args: {
          p_device_id: string
          p_idempotency_key?: string
          p_reason: string
        }
        Returns: Json
      }
      rpc_revoke_qr_token: {
        Args: {
          p_idempotency_key?: string
          p_reason: string
          p_token_id: string
        }
        Returns: Json
      }
      rpc_rotate_device_secret: {
        Args: { p_device_id: string; p_idempotency_key?: string }
        Returns: Json
      }
      rpc_save_academic_year: {
        Args: {
          p_activate?: boolean
          p_end_date: string
          p_idempotency_key?: string
          p_name: string
          p_start_date: string
        }
        Returns: Json
      }
      rpc_save_default_schedule: {
        Args: {
          p_check_in_end: string
          p_check_in_start: string
          p_check_out_end: string
          p_check_out_start: string
          p_day_of_week: number
          p_idempotency_key?: string
          p_is_active?: boolean
          p_late_grace_minutes: number
          p_on_time_until: string
        }
        Returns: Json
      }
      rpc_save_holiday: {
        Args: {
          p_day_type: string
          p_description: string
          p_end_date: string
          p_idempotency_key?: string
          p_start_date: string
        }
        Returns: Json
      }
      rpc_save_schedule: {
        Args: {
          p_check_in_end: string
          p_check_in_start: string
          p_check_out_end: string
          p_check_out_start: string
          p_class_id: string
          p_day_of_week: number
          p_idempotency_key?: string
          p_is_active?: boolean
          p_late_grace_minutes: number
          p_on_time_until: string
        }
        Returns: Json
      }
      rpc_scan_qr_attendance: {
        Args: {
          p_device_id: string
          p_device_secret: string
          p_idempotency_key?: string
          p_mode?: string
          p_raw_token: string
        }
        Returns: Json
      }
      rpc_scheduler_health: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      rpc_school_attendance_summary: {
        Args: { p_class_id?: string; p_end_date: string; p_start_date: string }
        Returns: Json
      }
      rpc_set_student_active: {
        Args: {
          p_idempotency_key?: string
          p_is_active: boolean
          p_reason: string
          p_student_id: string
        }
        Returns: Json
      }
      rpc_submit_attendance_request: {
        Args: {
          p_attachment_path?: string
          p_day_part?: Database["public"]["Enums"]["request_day_part"]
          p_end_date: string
          p_idempotency_key?: string
          p_partial_at?: string
          p_reason: string
          p_request_type: string
          p_start_date: string
          p_student_id: string
        }
        Returns: Json
      }
      rpc_remove_students_from_class: {
        Args: {
          p_academic_year_id: string
          p_class_id: string
          p_idempotency_key?: string
          p_student_ids: string[]
        }
        Returns: Json
      }
      rpc_update_class: {
        Args: {
          p_class_id: string
          p_homeroom_teacher_id?: string
          p_idempotency_key?: string
          p_name: string
        }
        Returns: Json
      }
      rpc_save_school_settings: {
        Args: {
          p_allow_student_leave_request: boolean
          p_attendance_formula: string
          p_default_alpa_cutoff_time: string
          p_idempotency_key?: string
          p_late_arrival_request_cutoff?: string
          p_logo_url: string
          p_require_checkout_scan: boolean
          p_school_address: string
          p_school_level: string
          p_school_name: string
          p_theme_color: string
          p_report_place?: string | null
          p_tu_officer_name?: string | null
          p_tu_officer_nip?: string | null
          p_student_affairs_name?: string | null
          p_student_affairs_nip?: string | null
          p_principal_name?: string | null
          p_principal_nip?: string | null
        }
        Returns: Json
      }
      rpc_update_school_settings: {
        Args: {
          p_allow_student_leave_request: boolean
          p_attendance_formula: string
          p_default_alpa_cutoff_time: string
          p_idempotency_key?: string
          p_require_checkout_scan: boolean
          p_school_level: string
          p_school_name: string
        }
        Returns: Json
      }
      rpc_update_student: {
        Args: {
          p_academic_year_id?: string
          p_class_id?: string
          p_full_name: string
          p_gender?: string
          p_idempotency_key?: string
          p_nis: string
          p_nisn?: string
          p_student_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      app_role:
        | "admin"
        | "kepala_sekolah"
        | "petugas_tu"
        | "petugas_piket"
        | "wali_kelas"
        | "siswa"
      attendance_event_type:
        | "check_in"
        | "check_out"
        | "manual_entry"
        | "correction"
        | "auto_alpa"
        | "request_approved"
        | "auto_bolos"
      attendance_source: "qr_scan" | "manual" | "system" | "request"
      attendance_status:
        | "hadir"
        | "terlambat"
        | "izin"
        | "sakit"
        | "alpa"
        | "bolos"
      calendar_day_type: "holiday" | "no_school" | "special_schedule"
      request_status: "pending" | "approved" | "rejected"
      request_type: "izin" | "sakit"
      request_day_part: "full_day" | "late_arrival" | "early_leave"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: [
        "admin",
        "kepala_sekolah",
        "petugas_tu",
        "petugas_piket",
        "wali_kelas",
        "siswa",
      ],
      attendance_event_type: [
        "check_in",
        "check_out",
        "manual_entry",
        "correction",
        "auto_alpa",
        "request_approved",
        "auto_bolos",
      ],
      attendance_source: ["qr_scan", "manual", "system", "request"],
      attendance_status: [
        "hadir",
        "terlambat",
        "izin",
        "sakit",
        "alpa",
        "bolos",
      ],
      calendar_day_type: ["holiday", "no_school", "special_schedule"],
      request_status: ["pending", "approved", "rejected"],
      request_type: ["izin", "sakit"],
    },
  },
} as const
