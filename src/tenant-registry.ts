const TELEGRAM_ID_PATTERN = /^[1-9][0-9]{0,15}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * In-memory identity links for the local foundation.
 * Owner bindings must come from a validated Mini App session and an authorized
 * workspace selection; updates never choose their own tenant.
 */
export class TenantRegistry {
  private readonly tenantByOwner = new Map<string, string>();
  private readonly tenantByConnection = new Map<string, string>();

  bindOwner(telegramUserId: string, tenantId: string): boolean {
    if (!TELEGRAM_ID_PATTERN.test(telegramUserId) || !IDENTIFIER_PATTERN.test(tenantId)) {
      return false;
    }

    const existingTenantId = this.tenantByOwner.get(telegramUserId);
    if (existingTenantId !== undefined && existingTenantId !== tenantId) {
      return false;
    }

    this.tenantByOwner.set(telegramUserId, tenantId);
    return true;
  }

  connect(connectionId: string, telegramUserId: string): boolean {
    if (!IDENTIFIER_PATTERN.test(connectionId)) {
      return false;
    }

    const tenantId = this.tenantByOwner.get(telegramUserId);
    if (tenantId === undefined) {
      return false;
    }

    const existingTenantId = this.tenantByConnection.get(connectionId);
    if (existingTenantId !== undefined && existingTenantId !== tenantId) {
      return false;
    }

    this.tenantByConnection.set(connectionId, tenantId);
    return true;
  }

  disconnect(connectionId: string, telegramUserId: string): boolean {
    const tenantId = this.tenantByOwner.get(telegramUserId);
    if (tenantId === undefined || this.tenantByConnection.get(connectionId) !== tenantId) {
      return false;
    }

    this.tenantByConnection.delete(connectionId);
    return true;
  }

  tenantForConnection(connectionId: string): string | undefined {
    return this.tenantByConnection.get(connectionId);
  }
}
