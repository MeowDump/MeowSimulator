// Which device ids a request attests.
//
// Android fills an id-attestation request with the ids of the phone it runs on, read before any
// profile applies, and the TA refuses ids that are not the ones it vouches for. So a request for
// this phone's own ids is answered with the profile's, which is what patch mode puts in a real
// leaf. Any other value is left alone for the TA to refuse, as real hardware does.

use kmr_wire::keymint::KeyParam;
use kmr_wire::types::AttestationIdInfo;

/// Replace each of this phone's `own` ids in `params` with the one `profile` attests. Returns how
/// many were replaced.
pub(crate) fn present_profile_ids(
    params: &mut [KeyParam],
    own: &AttestationIdInfo,
    profile: &AttestationIdInfo,
) -> usize {
    let mut replaced = 0;
    for param in params {
        let (asked, own, profile) = match param {
            KeyParam::AttestationIdBrand(v) => (v, &own.brand, &profile.brand),
            KeyParam::AttestationIdDevice(v) => (v, &own.device, &profile.device),
            KeyParam::AttestationIdProduct(v) => (v, &own.product, &profile.product),
            KeyParam::AttestationIdSerial(v) => (v, &own.serial, &profile.serial),
            KeyParam::AttestationIdImei(v) => (v, &own.imei, &profile.imei),
            KeyParam::AttestationIdSecondImei(v) => (v, &own.imei2, &profile.imei2),
            KeyParam::AttestationIdMeid(v) => (v, &own.meid, &profile.meid),
            KeyParam::AttestationIdManufacturer(v) => {
                (v, &own.manufacturer, &profile.manufacturer)
            }
            KeyParam::AttestationIdModel(v) => (v, &own.model, &profile.model),
            _ => continue,
        };
        if !own.is_empty() && !profile.is_empty() && asked == own && own != profile {
            asked.clone_from(profile);
            replaced += 1;
        }
    }
    replaced
}
