// Generated from local SQL migrations by scripts/generate-rpc-types.mjs. Do not edit.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
export type Database = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: {
      accept_invite: { Args: { invitation: string }; Returns: string };
      allocate_goal: { Args: { w: string; op: string; goal: string; account: string; direction: string; amount: string }; Returns: Json };
      archive_goal: { Args: { w: string; op: string; goal: string; expected_version: number; release_reservations: boolean }; Returns: Json };
      cancel_invite: { Args: { invitation: string }; Returns: string };
      clear_budget: { Args: { w: string; op: string; budget: string; expected_version: number }; Returns: Json };
      create_shared_workspace: { Args: Record<string, never>; Returns: string };
      delete_account: { Args: { w: string; op: string; account: string; expected_version: number }; Returns: Json };
      ensure_personal_workspace: { Args: Record<string, never>; Returns: string };
      invite_member: { Args: { w: string; recipient: string }; Returns: string };
      list_workspace_invitations: { Args: Record<string, never>; Returns: Json };
      list_workspaces: { Args: Record<string, never>; Returns: Json };
      monthly_report: { Args: { w: string; month_start: string }; Returns: Json };
      read_audit: { Args: { w: string; after_id?: string }; Returns: Json };
      read_record_history: { Args: { w: string; entity: string; item: string; after_id?: string }; Returns: Json };
      read_refundable: { Args: { w: string; expense: string }; Returns: Json };
      read_shared_view: { Args: { w: string; month_start: string }; Returns: Json };
      read_transaction_page: { Args: { w: string; from_date: string; until_date: string; cursor?: Json; page_size?: number; filters?: Json }; Returns: Json };
      read_transactions: { Args: { w: string; from_date: string; until_date: string; after_date?: string; after_id?: string; page_size?: number }; Returns: Json };
      read_workspace: { Args: { w: string }; Returns: Json };
      read_workspace_overview: { Args: { w: string; month_start: string }; Returns: Json };
      read_workspace_overview_v2: { Args: { w: string; month_start: string }; Returns: Json };
      save_financial_record: { Args: { w: string; op: string; entity: string; p: Json; expected_version?: number }; Returns: Json };
      save_split_income: { Args: { w: string; op: string; p: Json }; Returns: Json };
      save_transaction: { Args: { w: string; op: string; p: Json; expected_version?: number }; Returns: Json };
      void_transaction: { Args: { w: string; op: string; item: string; expected_version: number; reason: string }; Returns: Json };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
