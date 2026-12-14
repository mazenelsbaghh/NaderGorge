using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NaderGorge.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class SupportWhatsAppScopedIdentity : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<string>(
                name: "WhatsAppUserId",
                table: "live_support_whatsapp_bindings",
                type: "character varying(135)",
                maxLength: 135,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(32)",
                oldMaxLength: 32);

            migrationBuilder.AddColumn<string>(
                name: "BusinessScopedUserId",
                table: "live_support_whatsapp_bindings",
                type: "character varying(135)",
                maxLength: 135,
                nullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "PhoneNumber",
                table: "live_support_contact_blocks",
                type: "character varying(135)",
                maxLength: 135,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(32)",
                oldMaxLength: 32,
                oldNullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "PhoneNumber",
                table: "live_support_block_deliveries",
                type: "character varying(135)",
                maxLength: 135,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(32)",
                oldMaxLength: 32);

            migrationBuilder.CreateIndex(
                name: "IX_live_support_whatsapp_bindings_BusinessScopedUserId_LastInb~",
                table: "live_support_whatsapp_bindings",
                columns: new[] { "BusinessScopedUserId", "LastInboundAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_live_support_whatsapp_bindings_BusinessScopedUserId_LastInb~",
                table: "live_support_whatsapp_bindings");

            migrationBuilder.DropColumn(
                name: "BusinessScopedUserId",
                table: "live_support_whatsapp_bindings");

            migrationBuilder.AlterColumn<string>(
                name: "WhatsAppUserId",
                table: "live_support_whatsapp_bindings",
                type: "character varying(32)",
                maxLength: 32,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(135)",
                oldMaxLength: 135);

            migrationBuilder.AlterColumn<string>(
                name: "PhoneNumber",
                table: "live_support_contact_blocks",
                type: "character varying(32)",
                maxLength: 32,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(135)",
                oldMaxLength: 135,
                oldNullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "PhoneNumber",
                table: "live_support_block_deliveries",
                type: "character varying(32)",
                maxLength: 32,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(135)",
                oldMaxLength: 135);
        }
    }
}
