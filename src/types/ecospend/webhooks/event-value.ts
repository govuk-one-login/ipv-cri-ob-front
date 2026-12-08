export const ConsentEventValue = {
  AUTHORISED: 'Authorized',
  CANCELLED: 'Canceled',
  FAILED: 'Failed',
  PROCESSED: 'Processed',
  REJECTED: 'Rejected'
} as const

export type ConsentEventValue = (typeof ConsentEventValue)[keyof typeof ConsentEventValue]

export const AccountEventValue = {
  CREATED: 'Created',
  PROCESSED: 'Processed'
} as const

export type AccountEventValue = (typeof AccountEventValue)[keyof typeof AccountEventValue]

export const EventValue = {
  AUTHORISED: 'Authorized',
  CANCELLED: 'Canceled',
  CREATED: 'Created',
  FAILED: 'Failed',
  PROCESSED: 'Processed',
  REJECTED: 'Rejected'
} as const

export type EventValue = (typeof EventValue)[keyof typeof EventValue]
