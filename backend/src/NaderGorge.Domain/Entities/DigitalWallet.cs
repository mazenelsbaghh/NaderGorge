using System;
using System.Collections.Generic;
using NaderGorge.Domain.Common;

namespace NaderGorge.Domain.Entities;

public class DigitalWallet : BaseEntity
{
    public string PhoneNumber { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public decimal DailyLimit { get; set; }
    public decimal MonthlyLimit { get; set; }
    public decimal CurrentBalance { get; set; } = 0m;
    public string PairingToken { get; set; } = string.Empty;
    public string DeviceStatus { get; set; } = "Disconnected";
    public DateTime? LastSeenAt { get; set; }
    public bool IsActive { get; set; } = true;
    // NULL keeps existing wallets available for all teachers. An empty list never grants access.
    public Guid[]? AllowedTeacherIds { get; set; }

    public bool AllowsTeacher(Guid? teacherId) =>
        AllowedTeacherIds is null || (teacherId.HasValue && Array.IndexOf(AllowedTeacherIds, teacherId.Value) >= 0);

    public bool IsRechargePaused { get; set; }
    public string RechargePauseMessage { get; set; } = string.Empty;
    public DateTime? RechargeResumeAt { get; set; }
    
    /// <summary>
    /// Configurable SMS sender names to listen for. Stored as JSON array, e.g. ["VodafoneCash","VF-Cash"]
    /// </summary>
    public string SmsSenderFilters { get; set; } = "[\"VodafoneCash\"]";

    // Navigation
    public ICollection<RechargeRequest> RechargeRequests { get; set; } = new List<RechargeRequest>();
    public ICollection<IncomingSmsLog> IncomingSmsLogs { get; set; } = new List<IncomingSmsLog>();
}
