using System.Text.Json;
using NaderGorge.Application.Common;

namespace NaderGorge.Infrastructure.Services;

internal sealed record WhatsAppInboundIdentity(string? Phone, string? BusinessScopedUserId, string? ProfileName, string? Username, string? GroupJid = null)
{
    public string DisplayName => ProfileName ?? Username ?? LocalPhone ?? GroupJid ?? BusinessScopedUserId!;
    public string Address => GroupJid ?? Phone ?? BusinessScopedUserId!;
    public string? LocalPhone => Phone is null ? null : Phone.StartsWith("20", StringComparison.Ordinal) && Phone.Length == 12 ? "0" + Phone[2..] : Phone;

    public static WhatsAppInboundIdentity? Read(JsonElement envelope, JsonElement message)
    {
        var from = Text(message, "from");
        var phone = from is not null && !WhatsAppAddress.IsBusinessScoped(from) ? WhatsAppAddress.Normalize(from) : null;
        if (phone is not null && (phone.Length is < 7 or > 15)) phone = null;
        var scopedId = Text(message, "from_user_id") ?? Text(message, "user_id") ?? (WhatsAppAddress.IsBusinessScoped(from) ? from : null);
        if (scopedId is not null && !WhatsAppAddress.IsBusinessScoped(scopedId)) return null;
        var contacts = envelope.TryGetProperty("contacts", out var rows) && rows.ValueKind == JsonValueKind.Array
            ? rows.EnumerateArray().ToArray() : [];
        var contact = contacts.FirstOrDefault(row =>
            (phone is not null && Text(row, "wa_id") == phone) || (scopedId is not null && Text(row, "user_id") == scopedId));
        // Never attribute a multi-contact envelope to its first unrelated contact.
        if (contact.ValueKind == JsonValueKind.Undefined && contacts.Length == 1 && phone is null && scopedId is null) contact = contacts[0];
        scopedId ??= Text(contact, "user_id");
        if (scopedId is not null && !WhatsAppAddress.IsBusinessScoped(scopedId)) return null;
        var contactPhone = Text(contact, "wa_id");
        if (phone is null && contactPhone is not null)
        {
            var normalized = WhatsAppAddress.Normalize(contactPhone);
            if (!WhatsAppAddress.IsBusinessScoped(normalized) && normalized.Length is >= 7 and <= 15) phone = normalized;
        }
        if (phone is null && scopedId is null) return null;
        var profile = contact.ValueKind == JsonValueKind.Object && contact.TryGetProperty("profile", out var fields) ? fields : default;
        return new(phone, scopedId, ProfileText(profile, "name"), ProfileText(profile, "username"));
    }

    public static WhatsAppInboundIdentity? ReadManual(JsonElement envelope, JsonElement message)
    {
        var from = Text(message, "from");
        return from is not null && System.Text.RegularExpressions.Regex.IsMatch(from, @"\A\d+(?:-\d+)?@g\.us\z")
            ? new(null, null, ProfileText(message, "groupName"), null, from)
            : Read(envelope, message);
    }

    private static string? ProfileText(JsonElement profile, string field)
    {
        var text = Text(profile, field)?.Trim();
        return string.IsNullOrEmpty(text) ? null : text[..Math.Min(120, text.Length)];
    }

    private static string? Text(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var field) && field.ValueKind == JsonValueKind.String
            && !string.IsNullOrWhiteSpace(field.GetString()) ? field.GetString() : null;
}
