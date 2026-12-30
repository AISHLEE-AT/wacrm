import { createClient as createAdminClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

function getAdminClient() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

export async function POST(request: Request) {
  try {
    const { userId, phone, whatsapp, full_name, upi_id, location, main_category, hub_category, gemini_api_key, city, district, taluk, village, state, country, pincode, latitude, longitude, avatar_url, pushToken } = await request.json()

    if (!userId && !phone) {
      return NextResponse.json({ error: 'User ID or Phone number is required' }, { status: 400 })
    }

    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : null
    const cleanWhatsapp = whatsapp ? whatsapp.replace(/\D/g, '').slice(-10) : cleanPhone

    // 0. Primary: Forward profile update to OCI Production Backend (https://api.aisology.win/api/profile/update)
    let ociUpdateResult: any = null
    try {
      const ociRes = await fetch('https://api.aisology.win/api/profile/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          phone: cleanPhone || phone,
          whatsapp: cleanWhatsapp,
          full_name,
          upi_id,
          location,
          main_category,
          hub_category,
          gemini_api_key,
          city,
          district,
          taluk,
          village,
          state,
          country,
          pincode,
          latitude,
          longitude,
          avatar_url,
          pushToken,
        }),
        signal: AbortSignal.timeout(5000),
      })
      if (ociRes.ok) {
        const ociData = await ociRes.json()
        if (ociData?.profile) {
          ociUpdateResult = ociData.profile
        }
      }
    } catch (_) {}

    const admin = getAdminClient()

    // Build update object with only provided fields
    const updates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    }

    if (full_name !== undefined) updates.full_name = full_name.trim()
    if (cleanWhatsapp) updates.whatsapp = cleanWhatsapp
    if (upi_id !== undefined) updates.upi_id = upi_id.trim()
    if (location !== undefined) updates.location = location.trim()
    if (main_category !== undefined) updates.main_category = main_category
    if (gemini_api_key !== undefined) updates.gemini_api_key = gemini_api_key
    if (city !== undefined) updates.city = city
    if (district !== undefined) updates.district = district
    if (taluk !== undefined) updates.taluk = taluk
    if (village !== undefined) updates.village = village
    if (state !== undefined) updates.state = state
    if (country !== undefined) updates.country = country
    if (pincode !== undefined) updates.pincode = pincode
    if (latitude !== undefined) updates.latitude = latitude
    if (longitude !== undefined) updates.longitude = longitude
    if (avatar_url !== undefined) updates.avatar_url = avatar_url
    if (pushToken !== undefined) updates.push_token = pushToken

    // Strategy 1: Update by userId or id
    let updateResult = null
    if (userId) {
      const { data, error } = await admin
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select('*')
      
      if (data && data.length > 0) updateResult = data[0]
    }

    // Strategy 2: Fallback update by phone
    if (!updateResult && cleanPhone) {
      const { data, error } = await admin
        .from('profiles')
        .update(updates)
        .or(`phone.ilike.%${cleanPhone}%,whatsapp.ilike.%${cleanPhone}%`)
        .select('*')

      if (data && data.length > 0) updateResult = data[0]
    }

    if (!updateResult) {
      // Upsert profile if missing
      const targetId = userId || `user_${cleanPhone}`
      const { data: upsertData, error: upsertErr } = await admin
        .from('profiles')
        .upsert({
          id: targetId,
          phone: cleanPhone,
          whatsapp: cleanPhone,
          ...updates,
        }, { onConflict: 'id' })
        .select('*')
        .maybeSingle()

      updateResult = upsertData
    }

    return NextResponse.json({
      success: true,
      message: 'Profile updated successfully',
      profile: ociUpdateResult || updateResult,
    })
  } catch (err: any) {
    console.error('Error in /api/profile/update:', err)
    return NextResponse.json({ error: err.message || 'Failed to update profile' }, { status: 500 })
  }
}
