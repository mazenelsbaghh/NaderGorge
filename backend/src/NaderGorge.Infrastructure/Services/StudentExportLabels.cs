namespace NaderGorge.Infrastructure.Services;

internal static class StudentExportLabels
{
    internal static DateTime? BirthDate(DateTime? date) => date == DateTime.MinValue ? null : date?.Date;

    internal static string? YesNo(bool? value) => value switch { true => "نعم", false => "لا", null => null };

    internal static string? Gender(string? value) => value switch
    {
        "Male" => "ذكر", "Female" => "أنثى", _ => value
    };

    internal static string? Stage(string? value) => value switch
    {
        "Primary" => "ابتدائي", "Preparatory" => "إعدادي", "Secondary" => "ثانوي",
        "Baccalaureate" => "بكالوريا", "Azhari" => "أزهري", "American" => "أمريكي", _ => value
    };

    internal static string? SchoolType(string? value) => value switch
    {
        "Government" => "حكومية", "Language" => "لغات", "Experimental" => "تجريبية",
        "Private" => "خاصة", "Azhari" => "أزهرية", "American" => "أمريكية", _ => value
    };
}
