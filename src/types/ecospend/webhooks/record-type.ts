export const RecordType = {
  ACCOUNT: 'Account',
  ACCOUNT_TRANSACTION: 'AccountTransaction',
  CONSENT: 'Consent',
  CONSENT_TRANSACTION: 'ConsentTransaction'
} as const

export type RecordType = (typeof RecordType)[keyof typeof RecordType]
