import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRole, requireSession } from '@/shared/lib/authz'
import { listRoomImages, createRoomImage } from '@/domains/room/services/roomService'
import { createRoomImageSchema } from '@/domains/room/validations/roomSchema'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response
    const { user } = guard

    const { roomId } = await params
    const body = await req.json()
    const validated = createRoomImageSchema.parse(body)

    const result = await createRoomImage(
      roomId,
      validated,
      user.id,
      user.role
    )
    if (result.error) {
      return NextResponse.json({ data: null, error: result.error }, { status: result.status })
    }
    return NextResponse.json({ data: result.data, error: null }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { data: null, error: error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    console.error('[ROOM_IMAGES_POST]', error)
    return NextResponse.json({ data: null, error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const guard = await requireSession()
    if (!guard.ok) return guard.response

    const { roomId } = await params
    const result = await listRoomImages(roomId)
    if (result.error) {
      return NextResponse.json({ data: null, error: result.error }, { status: result.status })
    }
    return NextResponse.json({ data: result.data, error: null })
  } catch (error) {
    console.error('[ROOM_IMAGES_GET]', error)
    return NextResponse.json({ data: null, error: 'Internal server error' }, { status: 500 })
  }
}
