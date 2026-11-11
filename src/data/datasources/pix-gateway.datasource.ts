/**
 * DataSource do Gateway PIX (Asaas API / Sandbox Simulator).
 * Respeita o Flavor ativo em FlavorConfig:
 * - DEV: simula localmente o QR Code e o comprovante, sempre rotulados como `SANDBOX_SIMULATOR`.
 * - PROD: chama o Route Handler autenticado `/api/asaas/pix`. Qualquer falha vira
 *   `ServerException`; no modo PROD nunca existe comprovante simulado.
 */

import {
  FirebaseClientManager,
  FlavorConfig,
  ServerException,
  hasStringField,
  isPlainRecord,
} from '@/core';
import type {
  PixChargeEntity,
  PixQrPayloadTuple,
  PixTransferReceipt,
  PixTransferRequest,
} from '@/domain';

export interface IPixGatewayDataSource {
  createPixCharge(amount: number, description: string): Promise<PixChargeEntity>;
  executePixTransfer(request: PixTransferRequest): Promise<PixTransferReceipt>;
}

const STATIC_QR_VALIDITY_MS = 30 * 60 * 1000;

export class PixGatewayDataSourceImpl implements IPixGatewayDataSource {
  private _buildEmvCopyPaste(amount: number, description: string): string {
    const formattedAmount = amount.toFixed(2);
    const cleanDesc = description
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .slice(0, 20)
      .toUpperCase();
    return `00020126580014BR.GOV.BCB.PIX0136eximia-nexo-pix@eximiatech.com.br520400005303986540${formattedAmount.length}${formattedAmount}5802BR5913EXIMIA TECH6008BRASILIA62190515${cleanDesc}6304A1B2`;
  }

  private _isLiveGateway(): boolean {
    return FlavorConfig.getProfile().gateway.mode === 'ASAAS_AND_OPEN_FINANCE_API';
  }

  /** Chamada autenticada ao BFF. Lança `ServerException` com a mensagem real do servidor. */
  private async _postToGateway(
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const endpoint = '/api/asaas/pix';
    if (typeof fetch !== 'function') {
      throw new ServerException('Gateway PIX indisponível neste ambiente.', 503, endpoint);
    }

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: await FirebaseClientManager.buildApiHeaders(),
        body: JSON.stringify(body),
      });
    } catch {
      throw new ServerException('Sem conexão com o gateway PIX.', 503, endpoint);
    }

    const rawData: unknown = await response.json().catch(() => null);
    if (!response.ok || !isPlainRecord(rawData)) {
      const message =
        isPlainRecord(rawData) && hasStringField(rawData, 'error')
          ? rawData.error
          : `Gateway PIX respondeu com HTTP ${response.status}.`;
      throw new ServerException(message, response.status, endpoint);
    }
    return rawData;
  }

  public async createPixCharge(
    amount: number,
    description: string,
  ): Promise<PixChargeEntity> {
    const expiresAtIso = new Date(Date.now() + STATIC_QR_VALIDITY_MS).toISOString();

    if (this._isLiveGateway()) {
      const rawData = await this._postToGateway({
        action: 'CREATE_QR_CODE',
        amount,
        description,
      });
      if (!hasStringField(rawData, 'copyPasteCode')) {
        throw new ServerException('O gateway não devolveu o código PIX.', 502);
      }
      const tuple: PixQrPayloadTuple = [rawData.copyPasteCode, expiresAtIso];
      return {
        id: hasStringField(rawData, 'id') ? rawData.id : '',
        description,
        amount,
        status: 'CONFIRMED',
        qrPayload: tuple,
        qrCodeDataUrl: hasStringField(rawData, 'qrCodeDataUrl')
          ? rawData.qrCodeDataUrl
          : undefined,
        provider: 'ASAAS_API',
        createdAtIso: new Date().toISOString(),
      };
    }

    const qrTuple: PixQrPayloadTuple = [
      this._buildEmvCopyPaste(amount, description),
      expiresAtIso,
    ];
    return {
      id: `pix-qr-${Date.now()}`,
      description,
      amount,
      status: 'CONFIRMED',
      qrPayload: qrTuple,
      provider: 'SANDBOX_SIMULATOR',
      createdAtIso: new Date().toISOString(),
    };
  }

  public async executePixTransfer(
    request: PixTransferRequest,
  ): Promise<PixTransferReceipt> {
    if (this._isLiveGateway()) {
      const rawData = await this._postToGateway({
        action: 'CREATE_TRANSFER',
        idempotencyKey: crypto.randomUUID(),
        amount: request.amount,
        pixKey: request.pixKey,
        pixKeyType: request.pixKeyType,
        description: request.description,
      });
      if (!hasStringField(rawData, 'transferId')) {
        throw new ServerException('O gateway não confirmou a transferência.', 502);
      }
      return {
        transferId: rawData.transferId,
        // O identificador do SPI só existe depois da liquidação; vazio até lá.
        endToEndId: hasStringField(rawData, 'endToEndId') ? rawData.endToEndId : '',
        recipientName: request.recipientName,
        pixKeyType: request.pixKeyType,
        pixKey: request.pixKey,
        amount: request.amount,
        status: rawData.status === 'DONE' ? 'CONFIRMED' : 'PENDING',
        provider: 'ASAAS_API',
        processedAtIso: new Date().toISOString(),
      };
    }

    return {
      transferId: `sandbox-tx-${Date.now()}`,
      endToEndId: '',
      recipientName: request.recipientName,
      pixKeyType: request.pixKeyType,
      pixKey: request.pixKey,
      amount: request.amount,
      status: 'CONFIRMED',
      provider: 'SANDBOX_SIMULATOR',
      processedAtIso: new Date().toISOString(),
    };
  }
}
