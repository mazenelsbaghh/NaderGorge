using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace NaderGorge.Infrastructure.Services;

public sealed partial class BaileysWebhookService
{
    private sealed record ContactProfile(string Phone, string? Name, string? Username);

    private async Task UpdateContactsAsync(Guid accountId, JsonElement contacts, CancellationToken ct)
    {
        if (contacts.ValueKind != JsonValueKind.Array) return;
        var profiles = contacts.EnumerateArray().Select(ReadContact).OfType<ContactProfile>()
            .GroupBy(contact => contact.Phone).ToDictionary(group => group.Key, group => group.Last());
        foreach (var batch in profiles.Keys.Chunk(500))
        {
            var bindings = await db.LiveSupportWhatsAppBindings.Where(binding => binding.AccountId == accountId && batch.Contains(binding.WhatsAppUserId)).ToListAsync(ct);
            foreach (var binding in bindings)
            {
                var profile = profiles[binding.WhatsAppUserId];
                if (profile.Name is not null) binding.DisplayName = profile.Name;
                else if (binding.DisplayName == "عميل واتساب" && profile.Username is not null) binding.DisplayName = profile.Username;
                binding.Username = profile.Username ?? binding.Username;
                binding.Version++; binding.UpdatedAt = DateTime.UtcNow;
            }
            await db.SaveChangesAsync(ct);
        }
    }

    private static ContactProfile? ReadContact(JsonElement contact)
    {
        var phone = BaileysWhatsAppClient.Text(contact, "phone");
        if (phone is null || phone.Length is < 7 or > 15 || !phone.All(char.IsAsciiDigit)) return null;
        return new(phone, ContactText(contact, "name"), ContactText(contact, "username"));
    }

    private static string? ContactText(JsonElement contact, string field)
    {
        var text = BaileysWhatsAppClient.Text(contact, field)?.Trim();
        return string.IsNullOrEmpty(text) ? null : text[..Math.Min(120, text.Length)];
    }
}
