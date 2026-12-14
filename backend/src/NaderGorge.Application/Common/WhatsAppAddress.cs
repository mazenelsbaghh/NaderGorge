using System.Text.RegularExpressions;

namespace NaderGorge.Application.Common;

public static class WhatsAppAddress
{
    public static bool IsBusinessScoped(string? address) => address is not null &&
        Regex.IsMatch(address, @"\A[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}\z", RegexOptions.CultureInvariant);

    public static string Normalize(string address)
    {
        address = address.Trim();
        if (IsBusinessScoped(address)) return address;
        if (address.Any(char.IsAsciiLetter)) return string.Empty;
        var digits = new string(address.Where(char.IsAsciiDigit).ToArray());
        if (digits.StartsWith("00", StringComparison.Ordinal)) digits = digits[2..];
        return digits.Length == 11 && digits.StartsWith("01", StringComparison.Ordinal) ? "20" + digits[1..] : digits;
    }
}
