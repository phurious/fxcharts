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
  private: {
    Tables: {
      exchange_credentials: {
        Row: {
          created_at: number
          encrypted_payload: string
          id: string
          label: string
          owner_id: string
          provider: string
          sandbox: boolean
          updated_at: number
        }
        ComputedFields: never
        Insert: {
          created_at: number
          encrypted_payload: string
          id: string
          label: string
          owner_id: string
          provider: string
          sandbox: boolean
          updated_at: number
        }
        Update: {
          created_at?: number
          encrypted_payload?: string
          id?: string
          label?: string
          owner_id?: string
          provider?: string
          sandbox?: boolean
          updated_at?: number
        }
        Relationships: []
      }
      legacy_user_imports: {
        Row: {
          auth_id: string | null
          display_name: string
          imported_at: number
          legacy_id: string
          migrated_at: number | null
          payload: NonNullable<Json>
          username: string
        }
        ComputedFields: never
        Insert: {
          auth_id?: string | null
          display_name: string
          imported_at: number
          legacy_id: string
          migrated_at?: number | null
          payload: NonNullable<Json>
          username: string
        }
        Update: {
          auth_id?: string | null
          display_name?: string
          imported_at?: number
          legacy_id?: string
          migrated_at?: number | null
          payload?: NonNullable<Json>
          username?: string
        }
        Relationships: []
      }
      migration_runs: {
        Row: {
          id: string
          manifest: NonNullable<Json>
          updated_at: number
        }
        ComputedFields: never
        Insert: {
          id: string
          manifest: NonNullable<Json>
          updated_at: number
        }
        Update: {
          id?: string
          manifest?: NonNullable<Json>
          updated_at?: number
        }
        Relationships: []
      }
      schema_migrations: {
        Row: {
          applied_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          version: string
        }
        Update: {
          applied_at?: string
          version?: string
        }
        Relationships: []
      }
      script_publications: {
        Row: {
          id: string
          owner_id: string
          record: NonNullable<Json>
          request_id: string
          revision: number
        }
        ComputedFields: never
        Insert: {
          id: string
          owner_id: string
          record: NonNullable<Json>
          request_id: string
          revision: number
        }
        Update: {
          id?: string
          owner_id?: string
          record?: NonNullable<Json>
          request_id?: string
          revision?: number
        }
        Relationships: []
      }
      worker_status: {
        Row: {
          error: string | null
          heartbeat: number
          id: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          heartbeat: number
          id: string
        }
        Update: {
          error?: string | null
          heartbeat?: number
          id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_script_publications: {
        Args: { p_auth: string; p_legacy: string }
        Returns: undefined
      }
      read_workspace: { Args: { p_owner: string }; Returns: Json }
      write_workspace: {
        Args: {
          p_expected: number
          p_owner: string
          p_payload: Json
          p_time: number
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
      alert_events: {
        Row: {
          alert_id: string
          condition: string
          created_at: number
          id: string
          metric: string
          mode: string
          owner_id: string
          price: number
          read: boolean
          symbol: string
          target: number
        }
        ComputedFields: never
        Insert: {
          alert_id: string
          condition: string
          created_at: number
          id: string
          metric?: string
          mode: string
          owner_id: string
          price: number
          read?: boolean
          symbol: string
          target: number
        }
        Update: {
          alert_id?: string
          condition?: string
          created_at?: number
          id?: string
          metric?: string
          mode?: string
          owner_id?: string
          price?: number
          read?: boolean
          symbol?: string
          target?: number
        }
        Relationships: [
          {
            foreignKeyName: "alert_events_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_rules: {
        Row: {
          active: boolean
          condition: string
          created_at: number
          id: string
          last_price: number | null
          metric: string
          mode: string
          owner_id: string
          symbol: string
          target: number
          triggered_at: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          condition: string
          created_at: number
          id: string
          last_price?: number | null
          metric?: string
          mode: string
          owner_id: string
          symbol: string
          target: number
          triggered_at?: number | null
        }
        Update: {
          active?: boolean
          condition?: string
          created_at?: number
          id?: string
          last_price?: number | null
          metric?: string
          mode?: string
          owner_id?: string
          symbol?: string
          target?: number
          triggered_at?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "alert_rules_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      archive_targets: {
        Row: {
          enabled: boolean
          interval: string
          symbol: string
          worker_error: string | null
          worker_updated: number | null
        }
        ComputedFields: never
        Insert: {
          enabled: boolean
          interval: string
          symbol: string
          worker_error?: string | null
          worker_updated?: number | null
        }
        Update: {
          enabled?: boolean
          interval?: string
          symbol?: string
          worker_error?: string | null
          worker_updated?: number | null
        }
        Relationships: []
      }
      candles: {
        Row: {
          close: number
          fetched_at: number
          high: number
          interval: string
          low: number
          open: number
          symbol: string
          time: number
          volume: number
        }
        ComputedFields: never
        Insert: {
          close: number
          fetched_at: number
          high: number
          interval: string
          low: number
          open: number
          symbol: string
          time: number
          volume: number
        }
        Update: {
          close?: number
          fetched_at?: number
          high?: number
          interval?: string
          low?: number
          open?: number
          symbol?: string
          time?: number
          volume?: number
        }
        Relationships: []
      }
      chart_layouts: {
        Row: {
          created_at: number
          id: string
          name: string
          owner_id: string
          payload: NonNullable<Json>
          updated_at: number
        }
        ComputedFields: never
        Insert: {
          created_at: number
          id: string
          name: string
          owner_id: string
          payload: NonNullable<Json>
          updated_at: number
        }
        Update: {
          created_at?: number
          id?: string
          name?: string
          owner_id?: string
          payload?: NonNullable<Json>
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "chart_layouts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chart_script_instances: {
        Row: {
          chart_scope: string
          id: string
          owner_id: string
          payload: NonNullable<Json>
          position: number
          script_id: string
          version_id: string
        }
        ComputedFields: never
        Insert: {
          chart_scope: string
          id: string
          owner_id: string
          payload: NonNullable<Json>
          position: number
          script_id: string
          version_id: string
        }
        Update: {
          chart_scope?: string
          id?: string
          owner_id?: string
          payload?: NonNullable<Json>
          position?: number
          script_id?: string
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chart_script_instances_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chart_script_instances_owner_id_script_id_version_id_fkey"
            columns: ["owner_id", "script_id", "version_id"]
            isOneToOne: false
            referencedRelation: "customScript_script_versions"
            referencedColumns: ["owner_id", "script_id", "id"]
          },
        ]
      }
      drawings: {
        Row: {
          chart_id: string | null
          id: string
          layout_id: string | null
          owner_id: string
          payload: NonNullable<Json>
          position: number
          symbol: string
        }
        ComputedFields: never
        Insert: {
          chart_id?: string | null
          id: string
          layout_id?: string | null
          owner_id: string
          payload: NonNullable<Json>
          position: number
          symbol: string
        }
        Update: {
          chart_id?: string | null
          id?: string
          layout_id?: string | null
          owner_id?: string
          payload?: NonNullable<Json>
          position?: number
          symbol?: string
        }
        Relationships: [
          {
            foreignKeyName: "drawings_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      history_windows: {
        Row: {
          checked_at: number
          end: number
          interval: string
          limit_reason: string | null
          start: number
          symbol: string
        }
        ComputedFields: never
        Insert: {
          checked_at: number
          end: number
          interval: string
          limit_reason?: string | null
          start: number
          symbol: string
        }
        Update: {
          checked_at?: number
          end?: number
          interval?: string
          limit_reason?: string | null
          start?: number
          symbol?: string
        }
        Relationships: []
      }
      market_observations: {
        Row: {
          fetched_at: number
          funding_rate: number | null
          index_price: number | null
          long_short_ratio: number | null
          mark_price: number | null
          open_interest: number | null
          open_interest_value: number | null
          symbol: string
          time: number
        }
        ComputedFields: never
        Insert: {
          fetched_at: number
          funding_rate?: number | null
          index_price?: number | null
          long_short_ratio?: number | null
          mark_price?: number | null
          open_interest?: number | null
          open_interest_value?: number | null
          symbol: string
          time: number
        }
        Update: {
          fetched_at?: number
          funding_rate?: number | null
          index_price?: number | null
          long_short_ratio?: number | null
          mark_price?: number | null
          open_interest?: number | null
          open_interest_value?: number | null
          symbol?: string
          time?: number
        }
        Relationships: []
      }
      market_trades: {
        Row: {
          amount: number
          fetched_at: number
          price: number
          side: string | null
          symbol: string
          time: number
          trade_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          fetched_at: number
          price: number
          side?: string | null
          symbol: string
          time: number
          trade_id: string
        }
        Update: {
          amount?: number
          fetched_at?: number
          price?: number
          side?: string | null
          symbol?: string
          time?: number
          trade_id?: string
        }
        Relationships: []
      }
      customScript_script_versions: {
        Row: {
          created_at: number
          id: string
          owner_id: string
          script_id: string
          source: string
          source_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at: number
          id?: string
          owner_id: string
          script_id: string
          source: string
          source_hash: string
        }
        Update: {
          created_at?: number
          id?: string
          owner_id?: string
          script_id?: string
          source?: string
          source_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "customScript_script_versions_owner_id_script_id_fkey"
            columns: ["owner_id", "script_id"]
            isOneToOne: false
            referencedRelation: "customScript_scripts"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      customScript_scripts: {
        Row: {
          id: string
          library: boolean
          name: string
          owner_id: string
          position: number
          source: string
          updated_at: number
        }
        ComputedFields: never
        Insert: {
          id: string
          library?: boolean
          name: string
          owner_id: string
          position?: number
          source: string
          updated_at: number
        }
        Update: {
          id?: string
          library?: boolean
          name?: string
          owner_id?: string
          position?: number
          source?: string
          updated_at?: number
        }
        Relationships: [
          {
            foreignKeyName: "customScript_scripts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: number
          display_name: string
          id: string
          preferences: NonNullable<Json>
          username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: number
          display_name: string
          id: string
          preferences?: NonNullable<Json>
          username: string
        }
        Update: {
          created_at?: number
          display_name?: string
          id?: string
          preferences?: NonNullable<Json>
          username?: string
        }
        Relationships: []
      }
      workspaces: {
        Row: {
          owner_id: string
          payload: NonNullable<Json>
          presence: NonNullable<Json>
          updated_at: number
          version: number
        }
        ComputedFields: never
        Insert: {
          owner_id: string
          payload: NonNullable<Json>
          presence?: NonNullable<Json>
          updated_at: number
          version?: number
        }
        Update: {
          owner_id?: string
          payload?: NonNullable<Json>
          presence?: NonNullable<Json>
          updated_at?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_owner_id_fkey"
            columns: ["owner_id"]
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
      admin_legacy_quarantine: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_load_workspace: { Args: { p_owner: string }; Returns: Json }
      admin_staged_user: { Args: { p_id: string }; Returns: Json }
      claim_staged_user: {
        Args: { p_auth_id: string; p_legacy_id: string }
        Returns: undefined
      }
      claim_staged_workspace: {
        Args: { p_auth_id: string; p_legacy_id: string }
        Returns: undefined
      }
      create_alert_rule: { Args: { p_value: Json }; Returns: Json }
      evaluate_alert: {
        Args: { p_id: string; p_now: number; p_owner: string; p_price: number }
        Returns: boolean
      }
      history_archive_info: {
        Args: { p_interval: string; p_symbol: string }
        Returns: Json
      }
      import_workspace: {
        Args: { p_owner: string; p_payload: Json; p_updated_at: number }
        Returns: Json
      }
      load_workspace: { Args: Record<PropertyKey, never>; Returns: Json }
      merge_market_observation: {
        Args: {
          p_fetched_at: number
          p_symbol: string
          p_time: number
          p_value: Json
        }
        Returns: undefined
      }
      save_chart_layout: {
        Args: {
          p_expected_version: number
          p_id: string
          p_name: string
          p_payload: Json
          p_workspace: Json
        }
        Returns: Json
      }
      save_workspace: {
        Args: { p_expected_version: number; p_payload: Json }
        Returns: Json
      }
      script_publication_list: { Args: { p_filter: Json }; Returns: Json }
      script_publication_read: { Args: { p_id: string }; Returns: Json }
      script_publication_request: {
        Args: { p_owner: string; p_request_id: string }
        Returns: Json
      }
      script_publication_run_source: {
        Args: { p_id: string; p_version: number; p_viewer?: string }
        Returns: Json
      }
      script_publication_save: {
        Args: { p_expected: number; p_record: Json }
        Returns: undefined
      }
      set_archive_tracking: {
        Args: { p_enabled: boolean; p_interval: string; p_symbol: string }
        Returns: Json
      }
      stage_legacy_quarantine: { Args: { p_payload: Json }; Returns: undefined }
      stage_legacy_user: {
        Args: {
          p_display_name: string
          p_id: string
          p_imported_at: number
          p_payload: Json
          p_username: string
        }
        Returns: undefined
      }
      vault_delete: {
        Args: { p_id: string; p_owner: string }
        Returns: boolean
      }
      vault_get: { Args: { p_id: string; p_owner: string }; Returns: Json }
      vault_list: { Args: { p_owner: string }; Returns: Json }
      vault_save: { Args: { p_owner: string; p_row: Json }; Returns: undefined }
      verify_history_batch: {
        Args: { p_rows: Json; p_table: string }
        Returns: Json
      }
      worker_heartbeat: {
        Args: { p_error: string; p_id: string }
        Returns: undefined
      }
      worker_status: { Args: { p_id: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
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
  private: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
