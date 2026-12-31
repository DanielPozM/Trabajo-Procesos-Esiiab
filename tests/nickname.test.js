import test from 'node:test';
import assert from 'node:assert/strict';

import { UserRepository } from '../src/repositories/userRepository.js';
import { MatchmakingRepository } from '../src/repositories/matchmakingRepository.js';
import { UserService } from '../src/services/userService.js';
import { MatchmakingService } from '../src/services/matchmakingService.js';

function makeService() {
    const repository = new UserRepository();
    const emailService = {
        async sendVerificationEmail() {
            return { delivered: true };
        }
    };
    const service = new UserService(repository, {
        emailService,
        appBaseUrl: 'http://localhost:3000'
    });

    return { service, repository };
}

async function activeUser(service, repository, email) {
    const user = await service.register(email, 'password123');
    await repository.updateById(user.id, { active: true });

    return user;
}

test('guarda el nickname sin espacios sobrantes y lo devuelve en el perfil', async () => {
    const { service, repository } = makeService();
    const ana = await activeUser(service, repository, 'ana@test.com');

    const updated = await service.setNickname(ana.id, '  Ana Pirata  ');

    assert.equal(updated.nickname, 'Ana Pirata');
    assert.equal((await service.getUser(ana.id)).nickname, 'Ana Pirata');
});

test('rechaza nicknames demasiado cortos, largos o con caracteres no permitidos', async () => {
    const { service, repository } = makeService();
    const ana = await activeUser(service, repository, 'ana@test.com');

    for (const nickname of ['', 'a', 'x'.repeat(25), 'ana<script>', 'ana@x']) {
        await assert.rejects(
            () => service.setNickname(ana.id, nickname),
            { message: 'NICKNAME_INVALID' },
            `debería rechazar "${nickname}"`
        );
    }
});

test('no permite un nickname ya usado, sin distinguir mayúsculas', async () => {
    const { service, repository } = makeService();
    const ana = await activeUser(service, repository, 'ana@test.com');
    const bob = await activeUser(service, repository, 'bob@test.com');

    await service.setNickname(ana.id, 'Capitan');

    await assert.rejects(
        () => service.setNickname(bob.id, 'capitan'),
        { message: 'NICKNAME_TAKEN' }
    );
});

test('el propio jugador puede guardar de nuevo su nickname', async () => {
    const { service, repository } = makeService();
    const ana = await activeUser(service, repository, 'ana@test.com');

    await service.setNickname(ana.id, 'Capitan');
    const again = await service.setNickname(ana.id, 'CAPITAN');

    assert.equal(again.nickname, 'CAPITAN');
});

test('la mesa muestra el nickname y, sin él, el nombre del correo', async () => {
    const { service, repository } = makeService();
    const ana = await activeUser(service, repository, 'ana.lopez@test.com');
    const bob = await activeUser(service, repository, 'bob@test.com');

    await service.setNickname(ana.id, 'Capitana');

    const matchmaking = new MatchmakingService(
        new MatchmakingRepository()
    );

    await matchmaking.join(await service.getUser(ana.id));
    const { match } = await matchmaking.join(await service.getUser(bob.id));

    const names = Object.fromEntries(
        match.players.map(player => [player.userId, player.displayName])
    );

    assert.equal(names[String(ana.id)], 'Capitana');
    assert.equal(names[String(bob.id)], 'bob');
});
