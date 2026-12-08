export type TelegramEventType =
  | "business_connection"
  | "business_message"
  | "edited_business_message"
  | "deleted_business_messages";

export interface WorkspaceRepository {
  createWorkspace(workspaceId: string): Promise<boolean>;
  workspaceExists(workspaceId: string): Promise<boolean>;
}

export interface TelegramOwnerBindingRepository {
  bindOwner(telegramUserId: string, workspaceId: string): Promise<boolean>;
  workspaceForOwner(telegramUserId: string): Promise<string | undefined>;
}

export interface BusinessConnectionMappingRepository {
  enableConnection(connectionId: string, telegramUserId: string): Promise<string | undefined>;
  disableConnection(connectionId: string, telegramUserId: string): Promise<string | undefined>;
  tenantForEnabledConnection(connectionId: string): Promise<string | undefined>;
}

export interface ProcessedUpdateRepository {
  claimProcessedUpdate(updateId: number, eventType: TelegramEventType, connectionId: string): Promise<boolean>;
  forgetProcessedUpdate(updateId: number): Promise<void>;
}

export interface TenantRepositorySession extends
  WorkspaceRepository,
  TelegramOwnerBindingRepository,
  BusinessConnectionMappingRepository,
  ProcessedUpdateRepository {}

export interface TenantRepository extends TenantRepositorySession {
  transaction<T>(operation: (session: TenantRepositorySession) => Promise<T>): Promise<T>;
}
