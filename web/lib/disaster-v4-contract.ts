import { StrKey } from "@stellar/stellar-sdk";

export const DISASTER_V4_TESTNET_CONTRACT = "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK";

export function disasterV4ContractId(configured?: string | null): string | null {
  const id = configured?.trim() || DISASTER_V4_TESTNET_CONTRACT;
  return StrKey.isValidContract(id) ? id : null;
}
