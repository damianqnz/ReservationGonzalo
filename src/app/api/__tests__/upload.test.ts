import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { uploadImage, deleteImage } from '@/shared/lib/cloudinary-server'
import { POST as upload } from '@/app/api/upload/route'
import { DELETE as remove } from '@/app/api/upload/delete/route'
import { seedTwoOwners, owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/cloudinary-server', () => ({
  uploadImage: jest.fn(async (_b: Buffer, folder: string) => ({ publicId: `${folder}/new`, url: 'u' })),
  deleteImage: jest.fn(async () => undefined),
}))

const mockAuth = auth as unknown as jest.Mock

function postUpload(folder: string) {
  const form = new FormData()
  form.append('file', new File(['x'], 'a.png', { type: 'image/png' }))
  form.append('folder', folder)
  return upload(new Request('http://localhost/api/upload', { method: 'POST', body: form }))
}
const del = (publicId: string) =>
  remove(new NextRequest('http://localhost/api/upload/delete', { method: 'DELETE', body: JSON.stringify({ publicId }) }))

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockReset()
  jest.clearAllMocks()
})

describe('DELETE /api/upload/delete (S9)', () => {
  it('401 / 403 for anonymous and guest callers; nothing deleted', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await del('properties/casa-a/img1')).status).toBe(401)
    mockAuth.mockResolvedValue({ user: guest })
    expect((await del('properties/casa-a/img1')).status).toBe(403)
    expect(deleteImage).not.toHaveBeenCalled()
  })

  it('refuses an image registered to another owner', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await del('properties/casa-b/img2')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ data: null, error: 'Image not found.' })
    expect(deleteImage).not.toHaveBeenCalled()
  })

  it('refuses publicIds outside the allowlisted prefix', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await del('sample')).status).toBe(404)
    expect(deleteImage).not.toHaveBeenCalled()
  })

  it('deletes an own registered image', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await del('properties/casa-a/img1')
    expect(res.status).toBe(200)
    expect(deleteImage).toHaveBeenCalledWith('properties/casa-a/img1')
  })

  it('cleans up an own unregistered upload', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await del('properties/casa-a/orphan')).status).toBe(200)
    expect(deleteImage).toHaveBeenCalledWith('properties/casa-a/orphan')
  })

  it('an admin can delete any registered image', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await del('properties/casa-b/img2')).status).toBe(200)
  })

  it('400 for an empty publicId', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await del('')).status).toBe(400)
  })
})

describe('POST /api/upload folder allowlist (S9)', () => {
  it('rejects a folder outside the allowlisted prefix', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await postUpload('avatars')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ data: null, error: 'Invalid folder.' })
    expect(uploadImage).not.toHaveBeenCalled()
  })

  it('rejects a folder of a property the caller does not own', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await postUpload('properties/casa-b')).status).toBe(404)
    expect(uploadImage).not.toHaveBeenCalled()
  })

  it('uploads into an owned property folder', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await postUpload('properties/casa-a/rooms/r1')
    expect(res.status).toBe(201)
    expect(uploadImage).toHaveBeenCalledWith(expect.any(Buffer), 'properties/casa-a/rooms/r1')
  })
})
