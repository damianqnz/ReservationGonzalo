import '@testing-library/jest-dom'

// Signs guest access cookies; production reads it from the environment
process.env.AUTH_SECRET ??= 'test-auth-secret'
