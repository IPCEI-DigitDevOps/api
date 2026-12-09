import { FastifyInstance } from "fastify";
import { EntityManager, In } from "typeorm";
import { UserProfile } from "../../entities/public/users.profile.entity";
import { Users } from "../../entities/public/users.entity";
import { AdminActivityLog } from "../../entities/public/admin.activity.log.entity";
import { ApprovalRequest } from "../../entities/public/approval.request.entity";
import { EntityEnum } from "../../types/EntityEnum";
import { Approval } from "../../entities/public/approval.entity";
import { UserOrganization } from "../../entities/public/user.organizations.entity";
import { UserRelationship } from "../../entities/public/user.relationships.entity";
import { UserInvitation } from "../../entities/public/user.iniviation.entity";
import { Sessions } from "../../entities/public/sessions.entity";
import { UserDevices } from "../../entities/public/devices.entity";
import { UserOtpCodes } from "../../entities/public/user.otp.codes.entity";
import { UserTwoFARequest } from "../../entities/public/user.two.fa.request.entity";

/**
 * Removes test users from Keycloak and every database row that belongs to them.
 * The array is emptied in place, so the same array can be reused between tests.
 */
export async function cleanupUsers(app: FastifyInstance, agentCode: string, usernames: string[]) {

    for (const username of usernames) {
        try {
            await cleanupUser(app, agentCode, username);
            console.log('Deleted user:', username);
        } catch (error) {
            console.warn('Failed to delete user:', username, error);
        }
    }
    usernames.length = 0; // Clear array in-place
}


async function cleanupUser(app: FastifyInstance, agentCode: string, username: string) {
    const agent = app.agentList.find(p => p.agentCode === agentCode);
    const keycloackAdmin = agent?.keycloakAdminService;

    if (keycloackAdmin && username) {
        console.log('Cleaning up test user:', username);

        try {
            await keycloackAdmin.deleteUserByUserName(username);
        } catch (error) {
            console.warn('Failed to delete Keycloak user:', username, error);
        }
    }

    try {
        await app.orm["typeorm"].manager.transaction(async (manager: EntityManager) => {
            const userRepo = manager.getRepository(Users);

            const user = await userRepo.findOne({ where: { userName: username, agentId: agent.agentId } });

            if (!user) {
                console.log('User not found in DB:', username);
                return;
            }

            const userId = user.userId;
            const approvalRequestRepo = manager.getRepository(ApprovalRequest);
            const approvalRepo = manager.getRepository(Approval);
            const userOrgRepo = manager.getRepository(UserOrganization);
            const userRelRepo = manager.getRepository(UserRelationship);
            const invitationRepo = manager.getRepository(UserInvitation);

            // Approvals and approval requests about this user, and approvals made by this user
            const approvalRequests = await approvalRequestRepo.find({ where: { entityId: userId, entityType: EntityEnum.USERS } });
            const approvalRequestIds = approvalRequests.map(req => req.approvalRequestId);
            if (approvalRequestIds.length > 0) {
                await approvalRepo.delete({ approvalRequestId: In(approvalRequestIds) });
            }
            await approvalRepo.delete({ approvedByUserId: userId });
            await approvalRequestRepo.delete({ entityId: userId, entityType: EntityEnum.USERS });

            // Activity log rows about this user and rows written by this user
            await manager.getRepository(AdminActivityLog).delete({ entityType: EntityEnum.USERS, entityId: userId });
            await manager.getRepository(AdminActivityLog).delete({ createdBy: userId });

            // Rows without a foreign key to users: deleting the user would leave them orphaned
            await manager.getRepository(Sessions).delete({ userId });
            await manager.getRepository(UserDevices).delete({ userId });
            await manager.getRepository(UserOtpCodes).delete({ userId });
            await manager.getRepository(UserTwoFARequest).delete({ userId });

            // Invitations sent to or by this user
            await invitationRepo.delete({ userId });
            await invitationRepo.delete({ createdBy: userId });

            await manager.getRepository(UserProfile).delete({ userId });

            // Organizations: the ones this user owns, plus the ones left without members
            const userRels = await userRelRepo.find({ where: { userId } });
            const ownedOrgs = await userOrgRepo.find({ where: { rootUserId: userId } });
            const ownedOrgIds = ownedOrgs.map(org => org.userOrganizationId);

            // Delete relationships first (they reference user_organizations)
            await userRelRepo.delete({ userId });

            // Organizations can be shared by several users: only delete the ones left without members
            const orgIdsToDelete = new Set<number>(ownedOrgIds);
            for (const rel of userRels) {
                const remainingRels = await userRelRepo.count({ where: { userOrganizationId: rel.userOrganizationId } });
                if (remainingRels === 0) {
                    orgIdsToDelete.add(rel.userOrganizationId);
                }
            }

            if (orgIdsToDelete.size > 0) {
                const orgIds = [...orgIdsToDelete];
                await invitationRepo.delete({ userOrganizationId: In(orgIds) });
                await userRelRepo.delete({ userOrganizationId: In(orgIds) });
                await userOrgRepo.delete({ userOrganizationId: In(orgIds) });
            }

            await userRepo.delete({ userId });
        });


    } catch (error) {
        console.warn('Test cleanup failed for user:', username, error);
    }


}
